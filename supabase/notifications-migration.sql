-- Civil Club NMIT notification queue and private contact data.
-- Existing submission contacts are copied to a private table; legacy columns and values are retained.

begin;

alter table public.projects
  add column if not exists notification_publication_version integer not null default 0;

alter table public.project_submissions
  add column if not exists rejection_reason text,
  add column if not exists review_version integer not null default 0,
  add column if not exists reviewed_project_id bigint references public.projects(id) on delete set null;

create table if not exists public.project_submission_private_contacts (
  submission_id bigint primary key
    references public.project_submissions(id) on delete cascade,
  submitter_name text,
  submitter_email text,
  team_contacts jsonb not null default '[]'::jsonb
    check (jsonb_typeof(team_contacts) = 'array'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into public.project_submission_private_contacts as existing_contacts (
  submission_id, submitter_name, submitter_email, team_contacts
)
select
  submission.id,
  nullif(trim(to_jsonb(submission) ->> 'submitter_name'), ''),
  coalesce(
    nullif(lower(trim(to_jsonb(submission) ->> 'submitter_email')), ''),
    case
      when coalesce(to_jsonb(submission) ->> 'submitted_by', '')
        ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
        then lower(trim(to_jsonb(submission) ->> 'submitted_by'))
      else null
    end
  ),
  case
    when jsonb_typeof(to_jsonb(submission) -> 'team_members') = 'array'
      then to_jsonb(submission) -> 'team_members'
    when jsonb_typeof(to_jsonb(submission) -> 'team_members') is null
      or jsonb_typeof(to_jsonb(submission) -> 'team_members') = 'null'
      then '[]'::jsonb
    else jsonb_build_array(to_jsonb(submission) -> 'team_members')
  end
from public.project_submissions as submission
on conflict (submission_id) do update
set submitter_name = coalesce(
      nullif(trim(existing_contacts.submitter_name), ''),
      excluded.submitter_name
    ),
    submitter_email = coalesce(
      nullif(lower(trim(existing_contacts.submitter_email)), ''),
      excluded.submitter_email
    ),
    team_contacts = case
      when jsonb_array_length(existing_contacts.team_contacts) = 0
        and jsonb_array_length(excluded.team_contacts) > 0
        then excluded.team_contacts
      else existing_contacts.team_contacts
    end,
    updated_at = now();

drop trigger if exists civil_project_review_version on public.project_submissions;
drop trigger if exists civil_project_review_notifications on public.project_submissions;

create table if not exists public.project_notification_recipients (
  project_id bigint not null references public.projects(id) on delete cascade,
  recipient_name text not null,
  recipient_email text not null,
  member_role text,
  is_lead boolean not null default false,
  display_order integer not null default 0,
  created_at timestamptz not null default now()
);

create unique index if not exists project_notification_recipients_email_idx
  on public.project_notification_recipients (project_id, lower(recipient_email));

create table if not exists public.club_member_notification_contacts (
  member_id bigint primary key references public.team_members(id) on delete cascade,
  email text not null check (
    length(email) <= 254
    and email ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
  ),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.notification_deliveries (
  id uuid primary key default gen_random_uuid(),
  event_key text not null unique,
  event_type text not null check (event_type in (
    'project_approved', 'project_rejected', 'project_published', 'member_welcome'
  )),
  project_id bigint references public.projects(id) on delete set null,
  project_submission_id bigint references public.project_submissions(id) on delete set null,
  team_member_id bigint references public.team_members(id) on delete set null,
  entity_title text not null,
  recipient_name text not null,
  recipient_email text not null,
  rejection_reason text,
  status text not null default 'pending' check (
    status in ('pending', 'processing', 'accepted', 'failed')
  ),
  attempt_count integer not null default 0 check (attempt_count >= 0),
  provider_message_id text,
  provider_response jsonb,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_attempt_at timestamptz,
  locked_until timestamptz,
  accepted_at timestamptz
);

alter table public.notification_deliveries
  add column if not exists provider_response jsonb,
  add column if not exists accepted_at timestamptz;

create index if not exists notification_deliveries_status_created_idx
  on public.notification_deliveries (status, created_at);
create index if not exists notification_deliveries_project_idx
  on public.notification_deliveries (project_id, created_at desc);
create index if not exists notification_deliveries_member_idx
  on public.notification_deliveries (team_member_id, created_at desc);

alter table public.project_submission_private_contacts enable row level security;
alter table public.project_notification_recipients enable row level security;
alter table public.club_member_notification_contacts enable row level security;
alter table public.notification_deliveries enable row level security;

revoke all on public.project_submission_private_contacts,
  public.project_notification_recipients,
  public.club_member_notification_contacts,
  public.notification_deliveries from public, anon, authenticated;
revoke truncate, references, trigger on public.project_submission_private_contacts,
  public.project_notification_recipients,
  public.club_member_notification_contacts,
  public.notification_deliveries from service_role;
grant select, insert, update, delete on public.project_submission_private_contacts,
  public.project_notification_recipients,
  public.club_member_notification_contacts,
  public.notification_deliveries to service_role;

-- Public submissions now enter through the server-side intake function. Admin review
-- continues through the guarded RPC, so direct table writes cannot reintroduce PII.
revoke all
  on public.project_submissions from public, anon, authenticated, service_role;
grant select on public.project_submissions to service_role;

do $$
declare
  submission_id_sequence text;
begin
  submission_id_sequence := pg_get_serial_sequence('public.project_submissions', 'id');
  if submission_id_sequence is not null then
    execute format(
      'revoke all on sequence %s from public, anon, authenticated, service_role',
      submission_id_sequence
    );
  end if;
end;
$$;

create or replace function public.submit_civil_project_submission(
  p_title text,
  p_category text,
  p_description text,
  p_technologies text,
  p_github_url text,
  p_live_url text,
  p_demo_video_url text,
  p_submitter_name text,
  p_submitter_email text,
  p_team_members jsonb
)
returns bigint
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  submission_id bigint;
  team_member jsonb;
  member_name text;
  member_email text;
  member_details text;
  member_role text;
  private_team jsonb := '[]'::jsonb;
  public_team jsonb := '[]'::jsonb;
begin
  if coalesce(trim(p_title), '') = '' or length(p_title) > 300
     or coalesce(trim(p_category), '') = '' or length(p_category) > 120
     or coalesce(trim(p_description), '') = '' or length(p_description) > 10000 then
    raise exception 'Project title, category and description are required and must be within length limits';
  end if;
  if p_technologies is not null and length(p_technologies) > 2000 then
    raise exception 'Technologies must be 2000 characters or fewer';
  end if;
  if coalesce(trim(p_submitter_name), '') = '' or length(p_submitter_name) > 160
     or length(p_submitter_email) > 254
     or coalesce(trim(p_submitter_email), '') !~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise exception 'A valid submitting student name and email are required';
  end if;
  if jsonb_typeof(p_team_members) is distinct from 'array'
     or jsonb_array_length(p_team_members) > 50 then
    raise exception 'Project team must be an array of up to 50 members';
  end if;

  for team_member in select value from jsonb_array_elements(p_team_members)
  loop
    if jsonb_typeof(team_member) is distinct from 'object' then
      raise exception 'Each project team member must include contact details';
    end if;
    member_name := coalesce(
      nullif(trim(team_member ->> 'full_name'), ''),
      nullif(trim(team_member ->> 'name'), '')
    );
    member_email := lower(nullif(trim(team_member ->> 'email'), ''));
    member_details := coalesce(nullif(trim(team_member ->> 'details'), ''), member_name);
    member_role := nullif(trim(team_member ->> 'member_role'), '');
    if member_name is null or length(member_name) > 160
       or member_email is null or length(member_email) > 254
       or member_email !~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
      raise exception 'Each project team member requires a valid name and email';
    end if;
    private_team := private_team || jsonb_build_array(jsonb_build_object(
      'full_name', member_name,
      'details', left(member_details, 2000),
      'member_role', left(member_role, 120),
      'email', member_email
    ));
    public_team := public_team || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
      'full_name', regexp_replace(member_name, '[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+', '[private email removed]', 'gi'),
      'details', regexp_replace(left(member_details, 2000), '[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+', '[private email removed]', 'gi'),
      'member_role', regexp_replace(left(member_role, 120), '[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+', '[private email removed]', 'gi')
    )));
  end loop;

  insert into public.project_submissions (
    title, category, description, technologies, team_members,
    github_url, live_url, demo_video_url, status
  )
  values (
    trim(p_title), trim(p_category), trim(p_description),
    nullif(trim(p_technologies), ''), public_team,
    nullif(trim(p_github_url), ''), nullif(trim(p_live_url), ''),
    nullif(trim(p_demo_video_url), ''), 'pending'
  )
  returning id into submission_id;

  insert into public.project_submission_private_contacts (
    submission_id, submitter_name, submitter_email, team_contacts
  )
  values (
    submission_id, trim(p_submitter_name), lower(trim(p_submitter_email)), private_team
  );
  return submission_id;
end;
$$;

create or replace function public.bump_civil_project_publication_version()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
begin
  if new.published and new.submission_status is distinct from 'approved' then
    raise exception 'Only approved projects can be published';
  end if;
  if tg_op = 'INSERT' and new.published then
    if not exists (
      select 1 from public.project_notification_recipients
      where project_id = new.id
    ) then
      raise exception 'Add at least one private project recipient before publication';
    end if;
    new.notification_publication_version := greatest(new.notification_publication_version, 1);
  elsif tg_op = 'UPDATE' and new.published and not old.published then
    if not exists (
      select 1 from public.project_notification_recipients
      where project_id = new.id
    ) then
      raise exception 'Add at least one private project recipient before publication';
    end if;
    new.notification_publication_version := old.notification_publication_version + 1;
  end if;
  return new;
end;
$$;

drop trigger if exists civil_project_publication_version on public.projects;
create trigger civil_project_publication_version
before insert or update of published, submission_status on public.projects
for each row execute function public.bump_civil_project_publication_version();

create or replace function public.queue_civil_project_publication_notifications()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
begin
  if not new.published or new.submission_status is distinct from 'approved' then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.published then
    return new;
  end if;

  insert into public.notification_deliveries (
    event_key, event_type, project_id, entity_title,
    recipient_name, recipient_email
  )
  select
    'project-published:' || new.id || ':v' || new.notification_publication_version
      || ':' || lower(recipient.recipient_email),
    'project_published',
    new.id,
    new.title,
    recipient.recipient_name,
    lower(trim(recipient.recipient_email))
  from public.project_notification_recipients as recipient
  where recipient.project_id = new.id
  on conflict (event_key) do nothing;

  return new;
end;
$$;

drop trigger if exists civil_project_published_notifications on public.projects;
create trigger civil_project_published_notifications
after insert or update of published, submission_status on public.projects
for each row execute function public.queue_civil_project_publication_notifications();

create or replace function public.track_civil_project_review_version()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  contact public.project_submission_private_contacts%rowtype;
begin
  if new.status is distinct from old.status
     and new.status in ('approved', 'rejected') then
    select * into contact
    from public.project_submission_private_contacts
    where submission_id = new.id;
    if not found
       or coalesce(trim(contact.submitter_name), '') = ''
       or length(contact.submitter_email) > 254
       or coalesce(trim(contact.submitter_email), '') !~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
      raise exception 'A valid private submitter name and email are required before review';
    end if;
    new.review_version := old.review_version + 1;
  end if;
  return new;
end;
$$;

drop trigger if exists civil_project_review_version on public.project_submissions;
create trigger civil_project_review_version
before update of status on public.project_submissions
for each row execute function public.track_civil_project_review_version();

create or replace function public.queue_civil_project_review_notification()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  notification_type text;
  contact public.project_submission_private_contacts%rowtype;
begin
  if new.status is not distinct from old.status
     or new.status not in ('approved', 'rejected') then
    return new;
  end if;

  select * into contact
  from public.project_submission_private_contacts
  where submission_id = new.id;
  if not found then
    raise exception 'Private submission contacts are required to queue review notifications';
  end if;

  notification_type := case
    when new.status = 'approved' then 'project_approved'
    else 'project_rejected'
  end;
  insert into public.notification_deliveries (
    event_key, event_type, project_id, project_submission_id, entity_title,
    recipient_name, recipient_email, rejection_reason
  )
  values (
    notification_type || ':submission:' || new.id || ':review:' || new.review_version,
    notification_type,
    new.reviewed_project_id,
    new.id,
    new.title,
    contact.submitter_name,
    lower(trim(contact.submitter_email)),
    case when notification_type = 'project_rejected'
      then nullif(trim(new.rejection_reason), '') else null end
  )
  on conflict (event_key) do nothing;

  return new;
end;
$$;

drop trigger if exists civil_project_review_notifications on public.project_submissions;
create trigger civil_project_review_notifications
after update of status on public.project_submissions
for each row execute function public.queue_civil_project_review_notification();

create or replace function public.queue_civil_member_welcome(p_member_id bigint)
returns void
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
begin
  insert into public.notification_deliveries (
    event_key, event_type, team_member_id, entity_title,
    recipient_name, recipient_email
  )
  select
    'member-welcome:' || member.id,
    'member_welcome',
    member.id,
    member.name,
    member.name,
    lower(trim(contact.email))
  from public.team_members as member
  join public.club_member_notification_contacts as contact
    on contact.member_id = member.id
  where member.id = p_member_id
    and member.is_active = true
    and lower(member.member_type::text) = 'student'
  on conflict (event_key) do nothing;
end;
$$;

create or replace function public.require_civil_student_contact_before_activation()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
begin
  if new.is_active and lower(new.member_type::text) = 'student' then
    if tg_op = 'INSERT' then
      if not exists (
        select 1 from public.club_member_notification_contacts
        where member_id = new.id
      ) then
        raise exception 'Add a private student email before activating this member';
      end if;
    elsif (not old.is_active or lower(old.member_type::text) is distinct from 'student')
       and not exists (
         select 1 from public.club_member_notification_contacts
         where member_id = new.id
       ) then
      raise exception 'Add a private student email before activating this member';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists civil_member_activation_contact_required on public.team_members;
create trigger civil_member_activation_contact_required
before insert or update of is_active, member_type on public.team_members
for each row execute function public.require_civil_student_contact_before_activation();

create or replace function public.queue_civil_member_welcome_on_activation()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
begin
  if new.is_active and lower(new.member_type::text) = 'student' then
    if tg_op = 'INSERT' then
      perform public.queue_civil_member_welcome(new.id);
    elsif not old.is_active or lower(old.member_type::text) is distinct from 'student' then
      perform public.queue_civil_member_welcome(new.id);
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists civil_member_welcome_on_activation on public.team_members;
create trigger civil_member_welcome_on_activation
after insert or update of is_active, member_type on public.team_members
for each row execute function public.queue_civil_member_welcome_on_activation();

create or replace function public.replace_civil_project_notification_recipients(
  p_project_id bigint,
  p_recipients jsonb
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  recipient jsonb;
  recipient_name text;
  recipient_email text;
begin
  if jsonb_typeof(p_recipients) is distinct from 'array'
     or jsonb_array_length(p_recipients) > 51 then
    raise exception 'Project recipients must be an array of up to 51 people';
  end if;

  delete from public.project_notification_recipients
  where project_id = p_project_id;

  for recipient in select value from jsonb_array_elements(p_recipients)
  loop
    recipient_name := nullif(trim(recipient ->> 'recipient_name'), '');
    recipient_email := lower(nullif(trim(recipient ->> 'recipient_email'), ''));
    if recipient_name is null or recipient_email is null
       or length(recipient_email) > 254
       or recipient_email !~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
      raise exception 'Every notification recipient requires a valid name and email';
    end if;

    insert into public.project_notification_recipients (
      project_id, recipient_name, recipient_email, member_role, is_lead, display_order
    )
    values (
      p_project_id,
      recipient_name,
      recipient_email,
      nullif(trim(recipient ->> 'member_role'), ''),
      coalesce((recipient ->> 'is_lead')::boolean, false),
      coalesce((recipient ->> 'display_order')::integer, 0)
    )
    on conflict do nothing;
  end loop;
end;
$$;

create or replace function public.claim_civil_notification_delivery(p_delivery_id uuid)
returns setof public.notification_deliveries
language sql
security definer
set search_path = pg_catalog, pg_temp
as $$
  update public.notification_deliveries
  set status = 'processing',
      attempt_count = attempt_count + 1,
      last_attempt_at = now(),
      locked_until = now() + interval '5 minutes',
      last_error = null,
      updated_at = now()
  where id = p_delivery_id
    and (
      status = 'pending'
      or (status = 'processing' and locked_until < now())
    )
  returning *;
$$;

create or replace function public.review_civil_project_submission_with_notifications(
  p_submission_id bigint,
  p_approve boolean,
  p_rejection_reason text,
  p_submitter_name text,
  p_submitter_email text,
  p_team_members jsonb
)
returns bigint
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  submission public.project_submissions%rowtype;
  contact public.project_submission_private_contacts%rowtype;
  published_project_id bigint;
  team_member jsonb;
  member_name text;
  member_email text;
  member_role text;
  member_order integer := 0;
begin
  if p_approve is null then
    raise exception 'An approval or rejection decision is required';
  end if;
  if not coalesce(public.can_manage_civil_projects(), false) then
    raise exception 'Not authorized to review project submissions';
  end if;

  select * into submission
  from public.project_submissions
  where id = p_submission_id and status = 'pending'
  for update;
  if not found then
    raise exception 'Pending project submission not found';
  end if;

  select * into contact
  from public.project_submission_private_contacts
  where submission_id = p_submission_id
  for update;
  if not found then
    insert into public.project_submission_private_contacts (
      submission_id, submitter_name, submitter_email, team_contacts
    )
    values (p_submission_id, null, null, '[]'::jsonb);
    select * into contact
    from public.project_submission_private_contacts
    where submission_id = p_submission_id
    for update;
  end if;

  contact.submitter_name := coalesce(
    nullif(trim(p_submitter_name), ''),
    contact.submitter_name
  );
  contact.submitter_email := lower(coalesce(
    nullif(trim(p_submitter_email), ''),
    contact.submitter_email
  ));
  if coalesce(trim(contact.submitter_name), '') = ''
     or length(contact.submitter_email) > 254
     or coalesce(trim(contact.submitter_email), '') !~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise exception 'A valid submitting student name and email are required before review';
  end if;
  if p_rejection_reason is not null and length(p_rejection_reason) > 2000 then
    raise exception 'Rejection reason must be 2000 characters or fewer';
  end if;

  if p_approve then
    if p_team_members is not null then
      if jsonb_typeof(p_team_members) is distinct from 'array'
         or jsonb_array_length(p_team_members) > 50 then
        raise exception 'Project team contacts must be an array of up to 50 people';
      end if;
      contact.team_contacts := p_team_members;
    end if;
    if jsonb_typeof(contact.team_contacts) is distinct from 'array' then
      raise exception 'Project team contacts must be an array';
    end if;

    insert into public.projects (
      title, category, description, technologies, cover_image_url,
      demonstration_video_url, github_url, live_url, status,
      submission_status, published
    )
    values (
      submission.title, submission.category, submission.description,
      submission.technologies, submission.cover_image_url,
      submission.demo_video_url, submission.github_url, submission.live_url,
      'ongoing', 'approved', false
    )
    returning id into published_project_id;

    insert into public.project_notification_recipients (
      project_id, recipient_name, recipient_email, is_lead, display_order
    )
    values (
      published_project_id,
      contact.submitter_name,
      contact.submitter_email,
      true,
      0
    );

    insert into public.project_team_members (
      project_id, member_name, member_role, is_lead, display_order
    )
    values (
      published_project_id,
      regexp_replace(contact.submitter_name, '[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+', '[private email removed]', 'gi'),
      'Team Lead',
      true,
      0
    );

    for team_member in
      select value
      from jsonb_array_elements(contact.team_contacts)
    loop
      if jsonb_typeof(team_member) = 'string' then
        member_name := nullif(trim(team_member #>> '{}'), '');
        member_email := null;
        member_role := null;
      elsif jsonb_typeof(team_member) = 'object' then
        member_name := coalesce(
          nullif(trim(team_member ->> 'full_name'), ''),
          nullif(trim(team_member ->> 'name'), ''),
          nullif(trim(team_member ->> 'details'), '')
        );
        member_email := lower(nullif(trim(team_member ->> 'email'), ''));
        member_role := nullif(trim(team_member ->> 'member_role'), '');
      else
        raise exception 'Invalid project team contact';
      end if;

      if member_name is not null then
        if member_email is null or length(member_email) > 254
           or member_email !~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
          raise exception 'Enter a valid email address for every project team member before approval';
        end if;
        if lower(member_name) <> lower(contact.submitter_name) then
          insert into public.project_team_members (
            project_id, member_name, member_role, is_lead, display_order
          )
          values (
            published_project_id,
            regexp_replace(member_name, '[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+', '[private email removed]', 'gi'),
            regexp_replace(member_role, '[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+', '[private email removed]', 'gi'),
            false,
            member_order + 1
          );
        end if;

        insert into public.project_notification_recipients (
          project_id, recipient_name, recipient_email, member_role, display_order
        )
        values (
          published_project_id, member_name, member_email, member_role, member_order + 1
        )
        on conflict do nothing;
        member_order := member_order + 1;
      end if;
    end loop;
  end if;

  update public.project_submission_private_contacts
  set submitter_name = contact.submitter_name,
      submitter_email = contact.submitter_email,
      team_contacts = case when p_approve then contact.team_contacts else team_contacts end,
      updated_at = now()
  where submission_id = p_submission_id;

  update public.project_submissions
  set status = case when p_approve then 'approved' else 'rejected' end,
      team_members = case when p_approve
        then contact.team_contacts
        else team_members
      end,
      rejection_reason = case when p_approve then null else nullif(trim(p_rejection_reason), '') end,
      reviewed_project_id = published_project_id,
      reviewed_by = auth.uid(),
      reviewed_at = now()
  where id = p_submission_id;

  return published_project_id;
end;
$$;

create or replace function public.review_civil_project_submission(
  p_submission_id bigint,
  p_approve boolean
)
returns bigint
language sql
security definer
set search_path = pg_catalog, pg_temp
as $$
  select public.review_civil_project_submission_with_notifications(
    p_submission_id, p_approve, null, null, null, null
  );
$$;

revoke all on function public.submit_civil_project_submission(text, text, text, text, text, text, text, text, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.submit_civil_project_submission(text, text, text, text, text, text, text, text, text, jsonb)
  to service_role;

revoke all on function public.replace_civil_project_notification_recipients(bigint, jsonb)
  from public, anon, authenticated;
grant execute on function public.replace_civil_project_notification_recipients(bigint, jsonb)
  to service_role;

revoke all on function public.claim_civil_notification_delivery(uuid)
  from public, anon, authenticated;
grant execute on function public.claim_civil_notification_delivery(uuid)
  to service_role;

revoke all on function public.review_civil_project_submission_with_notifications(bigint, boolean, text, text, text, jsonb)
  from public, anon, service_role;
grant execute on function public.review_civil_project_submission_with_notifications(bigint, boolean, text, text, text, jsonb)
  to authenticated;
revoke all on function public.review_civil_project_submission(bigint, boolean)
  from public, anon, service_role;
grant execute on function public.review_civil_project_submission(bigint, boolean)
  to authenticated;

revoke all on function public.bump_civil_project_publication_version()
  from public, anon, authenticated, service_role;
revoke all on function public.queue_civil_project_publication_notifications()
  from public, anon, authenticated, service_role;
revoke all on function public.track_civil_project_review_version()
  from public, anon, authenticated, service_role;
revoke all on function public.queue_civil_project_review_notification()
  from public, anon, authenticated, service_role;
revoke all on function public.queue_civil_member_welcome(bigint)
  from public, anon, authenticated, service_role;
revoke all on function public.require_civil_student_contact_before_activation()
  from public, anon, authenticated, service_role;
revoke all on function public.queue_civil_member_welcome_on_activation()
  from public, anon, authenticated, service_role;

notify pgrst, 'reload schema';

commit;
