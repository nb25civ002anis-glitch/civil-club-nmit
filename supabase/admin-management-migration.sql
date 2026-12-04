-- Civil Club NMIT administrator roles and secure invitation support.
-- Run after migration.sql. Existing content is preserved.

alter table public.admin_users
  add column if not exists full_name text,
  add column if not exists role text not null default 'admin',
  add column if not exists status text not null default 'active',
  add column if not exists invited_by uuid references auth.users(id) on delete set null,
  add column if not exists accepted_at timestamptz;

alter table public.admin_users
  drop constraint if exists admin_users_role_check,
  add constraint admin_users_role_check
    check (role in ('super_admin','admin','content_manager')),
  drop constraint if exists admin_users_status_check,
  add constraint admin_users_status_check
    check (status in ('invited','active','suspended','revoked'));

create table if not exists public.admin_invitations (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  full_name text not null,
  role text not null check (role in ('super_admin','admin','content_manager')),
  status text not null default 'pending'
    check (status in ('pending','accepted','revoked','expired')),
  auth_user_id uuid references auth.users(id) on delete set null,
  invited_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  revoked_at timestamptz
);

alter table public.admin_invitations
  drop constraint if exists admin_invitations_role_check,
  add constraint admin_invitations_role_check
    check (role in ('super_admin','admin','content_manager'));

create unique index if not exists admin_invitations_pending_email_idx
  on public.admin_invitations (lower(email))
  where status = 'pending';
create index if not exists admin_invitations_status_created_idx
  on public.admin_invitations (status, created_at desc);
create index if not exists admin_users_status_role_idx
  on public.admin_users (status, role);

grant select, insert, update, delete on public.admin_users, public.admin_invitations to service_role;

create or replace function public.current_civil_club_role()
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select role
  from public.admin_users
  where user_id = auth.uid()
    and status = 'active'
  limit 1;
$$;

create or replace function public.is_civil_club_super_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(public.current_civil_club_role() = 'super_admin', false);
$$;

create or replace function public.is_civil_club_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.current_civil_club_role() in ('super_admin','admin','content_manager');
$$;

create or replace function public.can_manage_civil_projects()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.current_civil_club_role() in ('super_admin','admin','content_manager');
$$;

create or replace function public.can_manage_civil_events()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.current_civil_club_role() in ('super_admin','admin');
$$;

create or replace function public.can_manage_civil_gallery()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.current_civil_club_role() in ('super_admin','admin','content_manager');
$$;

create or replace function public.can_manage_civil_students()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.current_civil_club_role() in ('super_admin','admin');
$$;

create or replace function public.can_manage_civil_announcements()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.current_civil_club_role() in ('super_admin','content_manager');
$$;

revoke all on function public.current_civil_club_role() from public, anon;
revoke all on function public.is_civil_club_super_admin() from public, anon;
revoke all on function public.is_civil_club_admin() from public, anon;
revoke all on function public.can_manage_civil_projects() from public, anon;
revoke all on function public.can_manage_civil_events() from public, anon;
revoke all on function public.can_manage_civil_gallery() from public, anon;
revoke all on function public.can_manage_civil_students() from public, anon;
revoke all on function public.can_manage_civil_announcements() from public, anon;
grant execute on function public.current_civil_club_role() to authenticated;
grant execute on function public.is_civil_club_super_admin() to authenticated;
grant execute on function public.is_civil_club_admin() to authenticated;
grant execute on function public.can_manage_civil_projects() to authenticated;
grant execute on function public.can_manage_civil_events() to authenticated;
grant execute on function public.can_manage_civil_gallery() to authenticated;
grant execute on function public.can_manage_civil_students() to authenticated;
grant execute on function public.can_manage_civil_announcements() to authenticated;

create or replace function public.protect_last_civil_super_admin()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  active_super_admins integer;
  should_guard boolean := false;
begin
  if old.role = 'super_admin' and old.status = 'active' then
    if tg_op = 'DELETE' then
    should_guard := true;
    else
    should_guard := new.role is distinct from old.role
      or new.status is distinct from old.status;
    end if;
    if should_guard then
    perform pg_advisory_xact_lock(174923410, 1);
    select count(*) into active_super_admins
      from public.admin_users
      where role = 'super_admin' and status = 'active';
    if active_super_admins <= 1 then
      raise exception 'The last active Super Admin cannot be removed, suspended, or demoted';
    end if;
    end if;
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

drop trigger if exists protect_last_civil_super_admin on public.admin_users;
create trigger protect_last_civil_super_admin
before update or delete on public.admin_users
for each row execute function public.protect_last_civil_super_admin();

alter table public.admin_users enable row level security;
alter table public.admin_invitations enable row level security;
alter table public.student_profiles enable row level security;
alter table public.project_submissions enable row level security;
alter table public.event_registrations enable row level security;
alter table public.announcements enable row level security;
alter table public.projects enable row level security;
alter table public.project_team_members enable row level security;
alter table public.project_gallery enable row level security;
alter table public.events enable row level security;
alter table public.team_members enable row level security;
alter table public.gallery enable row level security;
alter table public.achievements enable row level security;
alter table public.club_settings enable row level security;

-- Remove earlier policies before rebuilding role-specific access rules. This prevents
-- permissive legacy policies from granting access alongside the new policies.
do $$
declare
  tbl text;
  pol record;
begin
  foreach tbl in array array[
    'admin_users','admin_invitations','student_profiles','project_submissions',
    'event_registrations','announcements','projects','project_team_members',
    'project_gallery','events','team_members','gallery','achievements','club_settings'
  ] loop
    for pol in
      select policyname from pg_policies
      where schemaname = 'public' and tablename = tbl
    loop
      execute format('drop policy %I on public.%I', pol.policyname, tbl);
    end loop;
  end loop;
end $$;

create policy "admins read own or super admin list"
  on public.admin_users for select to authenticated
  using ((user_id = auth.uid() and status = 'active')
      or public.is_civil_club_super_admin());

-- Invitation rows are only accessible to the service-role Edge Function.

create policy "public published projects"
  on public.projects for select to anon, authenticated
  using (published = true and submission_status = 'approved');
create policy "role managed projects"
  on public.projects for all to authenticated
  using (public.can_manage_civil_projects())
  with check (public.can_manage_civil_projects());

create policy "public approved project team"
  on public.project_team_members for select to anon, authenticated
  using (exists (
    select 1 from public.projects p
    where p.id = project_team_members.project_id
      and p.published = true and p.submission_status = 'approved'
  ));
create policy "role managed project team"
  on public.project_team_members for all to authenticated
  using (public.can_manage_civil_projects())
  with check (public.can_manage_civil_projects());

create policy "public approved project gallery"
  on public.project_gallery for select to anon, authenticated
  using (exists (
    select 1 from public.projects p
    where p.id = project_gallery.project_id
      and p.published = true and p.submission_status = 'approved'
  ));
create policy "role managed project gallery"
  on public.project_gallery for all to authenticated
  using (public.can_manage_civil_projects())
  with check (public.can_manage_civil_projects());

create policy "public project submissions"
  on public.project_submissions for insert to anon, authenticated
  with check (status = 'pending');
create policy "role managed project submissions"
  on public.project_submissions for all to authenticated
  using (public.can_manage_civil_projects())
  with check (public.can_manage_civil_projects());

create policy "public published events"
  on public.events for select to anon, authenticated
  using (is_published = true);
create policy "role managed events"
  on public.events for all to authenticated
  using (public.can_manage_civil_events())
  with check (public.can_manage_civil_events());

create policy "public register for open events"
  on public.event_registrations for insert to anon, authenticated
  with check (exists (
    select 1 from public.events e
    where e.id = event_id
      and e.is_published = true
      and e.registration_open = true
      and (e.registration_deadline is null or e.registration_deadline >= now())
  ));
create policy "event managers view registrations"
  on public.event_registrations for select to authenticated
  using (public.can_manage_civil_events());
create policy "event managers manage registrations"
  on public.event_registrations for update to authenticated
  using (public.can_manage_civil_events())
  with check (public.can_manage_civil_events());
create policy "event managers delete registrations"
  on public.event_registrations for delete to authenticated
  using (public.can_manage_civil_events());

create policy "public active team"
  on public.team_members for select to anon, authenticated
  using (is_active = true);
create policy "student managers manage team"
  on public.team_members for all to authenticated
  using (public.can_manage_civil_students())
  with check (public.can_manage_civil_students());

create policy "public gallery read"
  on public.gallery for select to anon, authenticated using (true);
create policy "role managed gallery"
  on public.gallery for all to authenticated
  using (public.can_manage_civil_gallery())
  with check (public.can_manage_civil_gallery());

create policy "public achievements read"
  on public.achievements for select to anon, authenticated using (true);
create policy "super admins manage achievements"
  on public.achievements for all to authenticated
  using (public.is_civil_club_super_admin())
  with check (public.is_civil_club_super_admin());

create policy "public club settings read"
  on public.club_settings for select to anon, authenticated using (true);
create policy "super admins manage club settings"
  on public.club_settings for all to authenticated
  using (public.is_civil_club_super_admin())
  with check (public.is_civil_club_super_admin());

create policy "public published announcements"
  on public.announcements for select to anon, authenticated
  using (is_published = true);
create policy "role managed announcements"
  on public.announcements for all to authenticated
  using (public.can_manage_civil_announcements())
  with check (public.can_manage_civil_announcements());

create policy "student managers manage profiles"
  on public.student_profiles for all to authenticated
  using (public.can_manage_civil_students())
  with check (public.can_manage_civil_students());

create or replace function public.accept_civil_admin_invitation(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  changed_rows integer;
begin
  if not exists (
    select 1 from public.admin_users
    where user_id = p_user_id and status = 'invited'
  ) or not exists (
    select 1 from public.admin_invitations
    where auth_user_id = p_user_id and status = 'pending'
  ) then
    raise exception 'Matching pending administrator invitation not found';
  end if;

  update public.admin_users
    set status = 'active', accepted_at = now()
    where user_id = p_user_id and status = 'invited';
  get diagnostics changed_rows = row_count;
  if changed_rows != 1 then
    raise exception 'Invitation account could not be activated';
  end if;

  update public.admin_invitations
    set status = 'accepted', accepted_at = now()
    where auth_user_id = p_user_id and status = 'pending';
  get diagnostics changed_rows = row_count;
  if changed_rows != 1 then
    raise exception 'Invitation record could not be accepted';
  end if;
end;
$$;

revoke all on function public.accept_civil_admin_invitation(uuid) from public, anon, authenticated;
grant execute on function public.accept_civil_admin_invitation(uuid) to service_role;

create or replace function public.review_civil_project_submission(
  p_submission_id bigint,
  p_approve boolean
)
returns bigint
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  submission public.project_submissions%rowtype;
  published_project_id bigint;
begin
  if public.current_civil_club_role() not in ('super_admin','admin','content_manager') then
    raise exception 'Not authorized to review project submissions';
  end if;

  select * into submission
    from public.project_submissions
    where id = p_submission_id and status = 'pending'
    for update;
  if not found then
    raise exception 'Pending project submission not found';
  end if;

  if p_approve then
    insert into public.projects (
      title, category, description, technologies, cover_image_url,
      demonstration_video_url, github_url, live_url, status,
      submission_status, published
    ) values (
      submission.title, submission.category, submission.description,
      submission.technologies, submission.cover_image_url,
      submission.demo_video_url, submission.github_url, submission.live_url,
      'ongoing', 'approved', true
    )
    returning id into published_project_id;
  end if;

  update public.project_submissions
    set status = case when p_approve then 'approved' else 'rejected' end,
        reviewed_by = auth.uid(),
        reviewed_at = now()
    where id = p_submission_id;

  return published_project_id;
end;
$$;

revoke all on function public.review_civil_project_submission(bigint, boolean) from public, anon;
grant execute on function public.review_civil_project_submission(bigint, boolean) to authenticated;

-- Storage write permissions follow the corresponding content role.
do $$
declare
  pol record;
begin
  for pol in
    select policyname from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and (
        coalesce(qual, '') like '%project-photos%'
        or coalesce(qual, '') like '%project-images%'
        or coalesce(qual, '') like '%team-photos%'
        or coalesce(qual, '') like '%gallery%'
        or coalesce(with_check, '') like '%project-photos%'
        or coalesce(with_check, '') like '%project-images%'
        or coalesce(with_check, '') like '%team-photos%'
        or coalesce(with_check, '') like '%gallery%'
      )
  loop
    execute format('drop policy %I on storage.objects', pol.policyname);
  end loop;
end $$;

create policy "civil club content managers upload project assets"
  on storage.objects for insert to authenticated
  with check (bucket_id in ('project-photos','project-images')
    and public.can_manage_civil_projects());
create policy "civil club content managers update project assets"
  on storage.objects for update to authenticated
  using (bucket_id in ('project-photos','project-images')
    and public.can_manage_civil_projects())
  with check (bucket_id in ('project-photos','project-images')
    and public.can_manage_civil_projects());
create policy "civil club content managers delete project assets"
  on storage.objects for delete to authenticated
  using (bucket_id in ('project-photos','project-images')
    and public.can_manage_civil_projects());
create policy "civil club gallery managers upload gallery assets"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'gallery' and public.can_manage_civil_gallery());
create policy "civil club gallery managers update gallery assets"
  on storage.objects for update to authenticated
  using (bucket_id = 'gallery' and public.can_manage_civil_gallery())
  with check (bucket_id = 'gallery' and public.can_manage_civil_gallery());
create policy "civil club gallery managers delete gallery assets"
  on storage.objects for delete to authenticated
  using (bucket_id = 'gallery' and public.can_manage_civil_gallery());
create policy "civil club admins upload team photos"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'team-photos' and public.can_manage_civil_students());
create policy "civil club admins update team photos"
  on storage.objects for update to authenticated
  using (bucket_id = 'team-photos' and public.can_manage_civil_students())
  with check (bucket_id = 'team-photos' and public.can_manage_civil_students());
create policy "civil club admins delete team photos"
  on storage.objects for delete to authenticated
  using (bucket_id = 'team-photos' and public.can_manage_civil_students());

notify pgrst, 'reload schema';
