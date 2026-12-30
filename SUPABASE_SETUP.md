# Supabase Setup

## Database

1. In Supabase **SQL Editor**, run [supabase/migration.sql](supabase/migration.sql) if the original schema has not already been installed.
2. Then run [supabase/admin-management-migration.sql](supabase/admin-management-migration.sql).
3. For an existing achievements table with only the original fields, run [supabase/achievements-schema-fix.sql](supabase/achievements-schema-fix.sql) to add the catalog columns required by the current UI and refresh the PostgREST schema cache. It does not modify existing records, image URLs, storage, or RLS policies. The broader [supabase/achievements-migration.sql](supabase/achievements-migration.sql) also changes achievement and storage policies; do not rerun it on a live project just to resolve a missing-column error.
4. Ensure the intended first administrator already exists in **Authentication → Users** and `public.admin_users`. Promote only the trusted owner account:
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

## Project and member email notifications

1. Run [supabase/pre-migration-check.sql](supabase/pre-migration-check.sql) or [supabase/pre-migration-report.sql](supabase/pre-migration-report.sql) read-only and resolve any reported blockers. Review [supabase/notifications-migration.sql](supabase/notifications-migration.sql) in full before applying it in the Supabase SQL Editor. It copies available legacy contacts into private tables, retains all existing columns and values, and revokes direct access to project submissions and private notification tables. Project submission intake and review then use validated server-side paths. Existing project and member records are preserved. The migration has not been applied by this workspace.
2. Verify a sender domain in Resend, then set the Edge Function secrets (never add these to frontend files or Git):
   ```powershell
   supabase secrets set RESEND_API_KEY=re_your_secret EMAIL_FROM="Civil Club NMIT <notifications@YOUR_VERIFIED_DOMAIN>" FRONTEND_URL=https://YOUR_SITE.netlify.app ALLOWED_ORIGINS=https://YOUR_SITE.netlify.app,http://localhost:5500
   ```
3. The `project-notifications` function accepts the public project-submission intake without a user JWT; every administrative action still independently verifies the user session and active `admin_users` role. After applying the migration and configuring secrets, deploy manually:
   ```powershell
   supabase functions deploy project-notifications
   ```
4. Resend acceptance is recorded as **Accepted by provider**, not as confirmed inbox delivery. Failed notifications remain retryable in the dashboard. Verify the domain and sender address before sending live messages.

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
