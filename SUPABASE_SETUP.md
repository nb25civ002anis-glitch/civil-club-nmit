# Supabase Setup

## Database

1. In Supabase **SQL Editor**, run [supabase/migration.sql](supabase/migration.sql) if the original schema has not already been installed.
2. Then run [supabase/admin-management-migration.sql](supabase/admin-management-migration.sql).
3. Run [supabase/achievements-migration.sql](supabase/achievements-migration.sql) to add achievement catalog fields and the dedicated asset bucket. This is additive and preserves existing achievement records and image URLs.
3. Ensure the intended first administrator already exists in **Authentication → Users** and `public.admin_users`. Promote only the trusted owner account:
   ```sql
   update public.admin_users
   set role = 'super_admin', status = 'active'
   where user_id = 'AUTH_USER_UUID';
   ```
   If there is no administrator row yet, create the Auth user first, then insert it:
   ```sql
   insert into public.admin_users (user_id, email, full_name, role, status)
   values ('AUTH_USER_UUID', 'OWNER_EMAIL', 'Owner Name', 'super_admin', 'active');
   ```
   Do not promote an account unless you control it. The initial bootstrap is intentionally an SQL Editor action; public sign-up cannot assign administrator roles.

## Secure invitation function

1. Configure Supabase Auth email delivery (preferably custom SMTP) and add the exact site URL ending in `/admin/accept-invite.html` to **Authentication → URL Configuration → Redirect URLs**.
2. Link this workspace to the correct Supabase project using the Supabase CLI, then deploy:
   ```powershell
   supabase link --project-ref YOUR_PROJECT_REF
   supabase functions deploy admin-management
   ```
3. Set the function's site origin(s); use comma-separated origins for production and local testing:
   ```powershell
   supabase secrets set FRONTEND_URL=https://YOUR_SITE.netlify.app ALLOWED_ORIGINS=https://YOUR_SITE.netlify.app,http://localhost:5500
   ```
   Hosted Supabase Edge Functions provide `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` to the runtime. For local `supabase functions serve`, use [supabase/functions/admin-management/.env.example](supabase/functions/admin-management/.env.example) as a template and provide real values in an untracked local env file.
4. The service-role key is used only inside the Edge Function. Never put it in `script.js`, `admin/admin.js`, Netlify public variables, or any other browser-delivered file.

## Frontend and local use

- The static website continues to use the Supabase URL and publishable key in `script.js` and `admin/admin.js`. The publishable key is public; database RLS is the security boundary.
- The public site is split across `index.html` (club overview), `projects.html` (published projects and student submissions), and `events.html` (published events and registration). These pages read and write the existing Supabase tables; no existing content, image references, or administrator records need to be migrated for this page reorganization.
- Serve the project root using a local static server, then open `index.html`. For invitation redirects during local testing, add the exact local callback URL to the Supabase Auth redirect allowlist and include the matching origin in `ALLOWED_ORIGINS`.
- Existing Netlify deployment can remain static. Deploy the new `admin/accept-invite.html` and JavaScript along with the site; the Edge Function deploys separately through Supabase CLI.

## Role access summary

- **Super Admin:** all management sections, administrator invitations and access controls.
- **Admin:** projects, events/registrations, team/student content, and gallery.
- **Content Manager:** projects, gallery, and announcements.

Achievement content remains restricted to **Super Admins**, matching the existing role and RLS permissions. The `civil-achievement-assets` bucket is used for achievement photographs, certificates, and posters; its write policies are Super Admin-only.

Dashboard visibility is only a usability layer. The migration replaces existing public-table policies with role-specific RLS rules; the invitation Edge Function independently verifies the current authenticated user and Super Admin role before every privileged action.
