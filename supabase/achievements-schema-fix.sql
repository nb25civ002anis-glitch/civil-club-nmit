
-- Civil Club NMIT: Safe achievements schema repair
-- Preserves existing achievement records and RLS policies.

BEGIN;

ALTER TABLE public.achievements
  ADD COLUMN IF NOT EXISTS category text,
  ADD COLUMN IF NOT EXISTS event_name text,
  ADD COLUMN IF NOT EXISTS award text,
  ADD COLUMN IF NOT EXISTS year integer,
  ADD COLUMN IF NOT EXISTS student_names text,
  ADD COLUMN IF NOT EXISTS team_name text,
  ADD COLUMN IF NOT EXISTS images jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS certificate_url text,
  ADD COLUMN IF NOT EXISTS poster_url text,
  ADD COLUMN IF NOT EXISTS is_featured boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_published boolean NOT NULL DEFAULT true;

-- Keep existing achievements published.
UPDATE public.achievements
SET is_published = true
WHERE is_published IS NULL;

-- New achievements must be published manually by an administrator.
ALTER TABLE public.achievements
  ALTER COLUMN is_published SET DEFAULT false;

NOTIFY pgrst, 'reload schema';

COMMIT;
