-- Civil Club NMIT achievements catalog and assets.
-- Safe to run repeatedly. Existing achievement rows and image URLs are preserved.

alter table public.achievements
  add column if not exists category text,
  add column if not exists event_name text,
  add column if not exists competition text,
  add column if not exists award text,
  add column if not exists year integer,
  add column if not exists student_names text,
  add column if not exists team_name text,
  add column if not exists images jsonb not null default '[]'::jsonb,
  add column if not exists certificate_url text,
  add column if not exists poster_url text,
  add column if not exists is_featured boolean not null default false,
  add column if not exists is_published boolean not null default true;

create index if not exists achievements_published_featured_idx
  on public.achievements (is_published, is_featured, achievement_date desc);

alter table public.achievements enable row level security;

drop policy if exists "public achievements read" on public.achievements;
drop policy if exists "public achievements" on public.achievements;
create policy "public achievements read"
  on public.achievements for select to anon, authenticated
  using (is_published = true);

drop policy if exists "super admins manage achievements" on public.achievements;
create policy "super admins manage achievements"
  on public.achievements for all to authenticated
  using (public.is_civil_club_super_admin())
  with check (public.is_civil_club_super_admin());

insert into storage.buckets (id, name, public)
values ('civil-achievement-assets', 'civil-achievement-assets', true)
on conflict (id) do nothing;

drop policy if exists "public read achievement assets" on storage.objects;
create policy "public read achievement assets"
  on storage.objects for select to anon, authenticated
  using (bucket_id = 'civil-achievement-assets');

drop policy if exists "super admins upload achievement assets" on storage.objects;
create policy "super admins upload achievement assets"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'civil-achievement-assets'
    and public.is_civil_club_super_admin());

drop policy if exists "super admins update achievement assets" on storage.objects;
create policy "super admins update achievement assets"
  on storage.objects for update to authenticated
  using (bucket_id = 'civil-achievement-assets'
    and public.is_civil_club_super_admin())
  with check (bucket_id = 'civil-achievement-assets'
    and public.is_civil_club_super_admin());

drop policy if exists "super admins delete achievement assets" on storage.objects;
create policy "super admins delete achievement assets"
  on storage.objects for delete to authenticated
  using (bucket_id = 'civil-achievement-assets'
    and public.is_civil_club_super_admin());

notify pgrst, 'reload schema';
