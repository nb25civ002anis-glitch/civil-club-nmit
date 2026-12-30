-- Civil Club NMIT notifications migration: read-only preflight.
-- Run this file against the target Supabase database before notifications-migration.sql.
-- Every executable statement below is a SELECT against PostgreSQL catalog views or
-- read-only privilege/introspection functions. This file does not change database state.
--
-- Review each result set. A missing baseline dependency, incompatible existing object,
-- missing constraint, or insufficient migration-role ownership can prevent the migration
-- from succeeding. Objects marked as migration-created/added are expected to be absent
-- before migration, but existing objects with incompatible definitions still need review.

-- 1. Identifies the database, server version, schema search path, and role running checks.
select
  current_database() as database_name,
  current_user as check_executed_as,
  current_setting('server_version') as server_version,
  current_setting('search_path') as search_path,
  current_schema() as current_schema;

-- 2. Required baseline and migration-created tables.
-- Missing BASELINE tables are blockers. New tables may be absent because the migration
-- creates them, but a pre-existing table is not repaired by CREATE TABLE IF NOT EXISTS.
with expected_tables(schema_name, table_name, object_kind, notes) as (
  values
    ('public', 'projects', 'BASELINE', 'Existing project records and publication fields'),
    ('public', 'project_submissions', 'BASELINE', 'Existing public project submissions'),
    ('public', 'team_members', 'BASELINE', 'Existing club members'),
    ('public', 'project_team_members', 'BASELINE', 'Existing public project team records'),
    ('public', 'project_submission_private_contacts', 'CREATED', 'Private submission contacts'),
    ('public', 'project_notification_recipients', 'CREATED', 'Private project notification recipients'),
    ('public', 'club_member_notification_contacts', 'CREATED', 'Private member email contacts'),
    ('public', 'notification_deliveries', 'CREATED', 'Per-recipient notification queue/history')
)
select
  expected.schema_name,
  expected.table_name,
  expected.object_kind,
  expected.notes,
  relation.oid is not null as exists_now,
  case
    when relation.oid is not null then 'PRESENT'
    when expected.object_kind = 'CREATED' then 'ABSENT; migration is expected to create it'
    else 'MISSING BASELINE TABLE; potential migration blocker'
  end as preflight_status,
  pg_catalog.pg_get_userbyid(relation.relowner) as current_owner,
  relation.relkind as relation_kind,
  relation.relrowsecurity as rls_enabled,
  relation.relforcerowsecurity as rls_forced
from expected_tables as expected
left join pg_catalog.pg_namespace as namespace
  on namespace.nspname = expected.schema_name
left join pg_catalog.pg_class as relation
  on relation.relnamespace = namespace.oid
 and relation.relname = expected.table_name
 and relation.relkind in ('r', 'p');

-- 3. Columns referenced by the migration, including exact expected types where known.
-- Actual SQL type, nullability, default, and identity status are reported. The
-- migration-added columns may be absent now; if already present, incompatible types
-- or nullability are not corrected by ADD COLUMN IF NOT EXISTS.
with expected_columns(
  schema_name, table_name, column_name, expected_type,
  object_kind, expected_not_null, notes
) as (
  values
    ('public', 'projects', 'id', 'bigint', 'BASELINE', null::boolean, 'Referenced primary/foreign-key target'),
    ('public', 'projects', 'title', 'text', 'BASELINE', null::boolean, 'Copied into project and notification records'),
    ('public', 'projects', 'category', 'text', 'BASELINE', null::boolean, 'Copied into project'),
    ('public', 'projects', 'description', 'text', 'BASELINE', null::boolean, 'Copied into project'),
    ('public', 'projects', 'technologies', 'text', 'BASELINE', null::boolean, 'Copied into project'),
    ('public', 'projects', 'cover_image_url', 'text', 'BASELINE', null::boolean, 'Copied into project'),
    ('public', 'projects', 'demonstration_video_url', 'text', 'BASELINE', null::boolean, 'Copied into project'),
    ('public', 'projects', 'github_url', 'text', 'BASELINE', null::boolean, 'Copied into project'),
    ('public', 'projects', 'live_url', 'text', 'BASELINE', null::boolean, 'Copied into project'),
    ('public', 'projects', 'status', 'text', 'BASELINE', null::boolean, 'Set when an approved submission becomes a project'),
    ('public', 'projects', 'submission_status', 'text', 'BASELINE', null::boolean, 'Approval state checked before publication'),
    ('public', 'projects', 'published', 'boolean', 'BASELINE', null::boolean, 'Publication trigger condition'),
    ('public', 'projects', 'notification_publication_version', 'integer', 'ADD_COLUMN', true, 'Added with NOT NULL DEFAULT 0'),

    ('public', 'project_submissions', 'id', 'bigint', 'BASELINE', null::boolean, 'Submission key and notification foreign-key target'),
    ('public', 'project_submissions', 'title', 'text', 'BASELINE', null::boolean, 'Reviewed and copied into project'),
    ('public', 'project_submissions', 'category', 'text', 'BASELINE', null::boolean, 'Copied into project'),
    ('public', 'project_submissions', 'description', 'text', 'BASELINE', null::boolean, 'Copied into project'),
    ('public', 'project_submissions', 'technologies', 'text', 'BASELINE', null::boolean, 'Copied into project'),
    ('public', 'project_submissions', 'team_members', 'jsonb', 'BASELINE', null::boolean, 'Column retained; approval may replace existing values with contact.team_contacts; private contact records are maintained separately in project_submission_private_contacts; direct table access is restricted by database permissions'),
    ('public', 'project_submissions', 'cover_image_url', 'text', 'BASELINE', null::boolean, 'Copied into project'),
    ('public', 'project_submissions', 'demo_video_url', 'text', 'BASELINE', null::boolean, 'Copied into project'),
    ('public', 'project_submissions', 'live_url', 'text', 'BASELINE', null::boolean, 'Copied into project'),
    ('public', 'project_submissions', 'github_url', 'text', 'BASELINE', null::boolean, 'Copied into project'),
    ('public', 'project_submissions', 'status', 'text', 'BASELINE', null::boolean, 'Review trigger and RPC condition'),
    ('public', 'project_submissions', 'submitted_by', 'text', 'BASELINE', null::boolean, 'Legacy values retained; contacts copied privately when available; direct table access restricted'),
    ('public', 'project_submissions', 'reviewed_by', 'uuid', 'BASELINE', null::boolean, 'Set to auth.uid() by review RPC'),
    ('public', 'project_submissions', 'reviewed_at', 'timestamp with time zone', 'BASELINE', null::boolean, 'Set by review RPC'),
    ('public', 'project_submissions', 'rejection_reason', 'text', 'ADD_COLUMN', false, 'Added as nullable text'),
    ('public', 'project_submissions', 'review_version', 'integer', 'ADD_COLUMN', true, 'Added with NOT NULL DEFAULT 0'),
    ('public', 'project_submissions', 'reviewed_project_id', 'bigint', 'ADD_COLUMN', false, 'Added with a foreign key to projects(id)'),
    ('public', 'team_members', 'id', null::text, 'BASELINE', null::boolean, 'Referenced by member contact and delivery foreign keys'),
    ('public', 'team_members', 'name', 'text', 'BASELINE', null::boolean, 'Used for welcome notification'),
    ('public', 'team_members', 'is_active', 'boolean', 'BASELINE', null::boolean, 'Activation trigger condition'),
    ('public', 'team_members', 'member_type', null::text, 'BASELINE', null::boolean, 'Compared as text to student'),

    ('public', 'project_team_members', 'project_id', 'bigint', 'BASELINE', null::boolean, 'Project-team insert'),
    ('public', 'project_team_members', 'member_name', 'text', 'BASELINE', null::boolean, 'Project-team insert'),
    ('public', 'project_team_members', 'member_role', 'text', 'BASELINE', null::boolean, 'Project-team insert'),
    ('public', 'project_team_members', 'is_lead', 'boolean', 'BASELINE', null::boolean, 'Project-team insert'),
    ('public', 'project_team_members', 'display_order', 'integer', 'BASELINE', null::boolean, 'Project-team insert'),

    ('public', 'project_submission_private_contacts', 'submission_id', 'bigint', 'CREATED', true, 'Primary key and cascading submission foreign key'),
    ('public', 'project_submission_private_contacts', 'submitter_name', 'text', 'CREATED', false, 'Private submitter name'),
    ('public', 'project_submission_private_contacts', 'submitter_email', 'text', 'CREATED', false, 'Private submitter email'),
    ('public', 'project_submission_private_contacts', 'team_contacts', 'jsonb', 'CREATED', true, 'Private contact array with JSON type check'),
    ('public', 'project_submission_private_contacts', 'created_at', 'timestamp with time zone', 'CREATED', true, 'Creation timestamp'),
    ('public', 'project_submission_private_contacts', 'updated_at', 'timestamp with time zone', 'CREATED', true, 'Update timestamp'),

    ('public', 'project_notification_recipients', 'project_id', 'bigint', 'CREATED', true, 'Project foreign key'),
    ('public', 'project_notification_recipients', 'recipient_name', 'text', 'CREATED', true, 'Private recipient name'),
    ('public', 'project_notification_recipients', 'recipient_email', 'text', 'CREATED', true, 'Private recipient email'),
    ('public', 'project_notification_recipients', 'member_role', 'text', 'CREATED', false, 'Optional recipient role'),
    ('public', 'project_notification_recipients', 'is_lead', 'boolean', 'CREATED', true, 'Lead marker'),
    ('public', 'project_notification_recipients', 'display_order', 'integer', 'CREATED', true, 'Recipient display order'),
    ('public', 'project_notification_recipients', 'created_at', 'timestamp with time zone', 'CREATED', true, 'Creation timestamp'),

    ('public', 'club_member_notification_contacts', 'member_id', 'bigint', 'CREATED', true, 'Member primary/foreign key'),
    ('public', 'club_member_notification_contacts', 'email', 'text', 'CREATED', true, 'Private member email'),
    ('public', 'club_member_notification_contacts', 'created_at', 'timestamp with time zone', 'CREATED', true, 'Creation timestamp'),
    ('public', 'club_member_notification_contacts', 'updated_at', 'timestamp with time zone', 'CREATED', true, 'Update timestamp'),

    ('public', 'notification_deliveries', 'id', 'uuid', 'CREATED', true, 'Delivery primary key; defaults to gen_random_uuid()'),
    ('public', 'notification_deliveries', 'event_key', 'text', 'CREATED', true, 'Unique idempotency key'),
    ('public', 'notification_deliveries', 'event_type', 'text', 'CREATED', true, 'Notification kind'),
    ('public', 'notification_deliveries', 'project_id', 'bigint', 'CREATED', false, 'Optional project foreign key'),
    ('public', 'notification_deliveries', 'project_submission_id', 'bigint', 'CREATED', false, 'Optional submission foreign key'),
    ('public', 'notification_deliveries', 'team_member_id', 'bigint', 'CREATED', false, 'Optional member foreign key'),
    ('public', 'notification_deliveries', 'entity_title', 'text', 'CREATED', true, 'Project or member label'),
    ('public', 'notification_deliveries', 'recipient_name', 'text', 'CREATED', true, 'Recipient name'),
    ('public', 'notification_deliveries', 'recipient_email', 'text', 'CREATED', true, 'Private recipient email'),
    ('public', 'notification_deliveries', 'rejection_reason', 'text', 'CREATED', false, 'Optional rejection reason'),
    ('public', 'notification_deliveries', 'status', 'text', 'CREATED', true, 'Delivery state'),
    ('public', 'notification_deliveries', 'attempt_count', 'integer', 'CREATED', true, 'Retry count'),
    ('public', 'notification_deliveries', 'provider_message_id', 'text', 'CREATED', false, 'Optional provider ID'),
    ('public', 'notification_deliveries', 'provider_response', 'jsonb', 'ADD_COLUMN', false, 'Most recent provider HTTP response'),
    ('public', 'notification_deliveries', 'last_error', 'text', 'CREATED', false, 'Optional failure details'),
    ('public', 'notification_deliveries', 'created_at', 'timestamp with time zone', 'CREATED', true, 'Creation timestamp'),
    ('public', 'notification_deliveries', 'updated_at', 'timestamp with time zone', 'CREATED', true, 'Update timestamp'),
    ('public', 'notification_deliveries', 'last_attempt_at', 'timestamp with time zone', 'CREATED', false, 'Optional last attempt timestamp'),
    ('public', 'notification_deliveries', 'locked_until', 'timestamp with time zone', 'CREATED', false, 'Optional processing lease'),
    ('public', 'notification_deliveries', 'accepted_at', 'timestamp with time zone', 'ADD_COLUMN', false, 'Time Resend accepted the request')
)
select
  expected.table_name,
  expected.column_name,
  expected.object_kind,
  expected.notes,
  actual_type.format_type as actual_type,
  expected.expected_type,
  case
    when relation.oid is null and expected.object_kind in ('CREATED', 'ADD_COLUMN')
      then 'TABLE ABSENT; migration creates table and column'
    when relation.oid is null
      then 'MISSING BASELINE TABLE'
    when attribute.attnum is null and expected.object_kind = 'ADD_COLUMN'
      then 'COLUMN ABSENT; migration adds it'
    when attribute.attnum is null and expected.object_kind = 'CREATED'
      then 'MISSING COLUMN on existing CREATE TABLE IF NOT EXISTS table; migration will not add it'
    when attribute.attnum is null
      then 'MISSING REQUIRED BASELINE COLUMN'
    when expected.expected_type is not null
      and actual_type.format_type is distinct from expected.expected_type
      then 'TYPE MISMATCH; migration does not repair this column'
    when expected.expected_not_null is not null
      and attribute.attnotnull is distinct from expected.expected_not_null
      then 'NULLABILITY MISMATCH; migration may not repair this column'
    else 'PRESENT'
  end as preflight_status,
  attribute.attnotnull as actual_not_null,
  expected.expected_not_null,
  pg_catalog.pg_get_expr(default_value.adbin, default_value.adrelid) as actual_default,
  attribute.attidentity as identity_kind
from expected_columns as expected
left join pg_catalog.pg_namespace as namespace
  on namespace.nspname = expected.schema_name
left join pg_catalog.pg_class as relation
  on relation.relnamespace = namespace.oid
 and relation.relname = expected.table_name
 and relation.relkind in ('r', 'p')
left join pg_catalog.pg_attribute as attribute
  on attribute.attrelid = relation.oid
 and attribute.attname = expected.column_name
 and attribute.attnum > 0
 and not attribute.attisdropped
left join pg_catalog.pg_type as data_type
  on data_type.oid = attribute.atttypid
left join lateral (
  select pg_catalog.format_type(attribute.atttypid, attribute.atttypmod) as format_type
  where attribute.attnum is not null
) as actual_type on true
left join pg_catalog.pg_attrdef as default_value
  on default_value.adrelid = relation.oid
 and default_value.adnum = attribute.attnum
order by expected.table_name, expected.column_name;

-- 4. Primary/unique constraints on referenced key columns.
-- The migration creates foreign keys to these columns; each referenced key must have
-- a compatible primary/unique constraint. Type compatibility is shown in section 3.
with referenced_keys(schema_name, table_name, column_name) as (
  values
    ('public', 'projects', 'id'),
    ('public', 'project_submissions', 'id'),
    ('public', 'team_members', 'id')
)
select
  referenced.table_name,
  referenced.column_name,
  constraint_info.constraint_names,
  coalesce(constraint_info.has_primary_or_unique_constraint, false) as has_primary_or_unique_constraint,
  case
    when relation.oid is null then 'TABLE MISSING'
    when attribute.attnum is null then 'COLUMN MISSING'
    when coalesce(constraint_info.has_primary_or_unique_constraint, false) then 'KEY CONSTRAINT PRESENT'
    else 'MISSING PRIMARY/UNIQUE CONSTRAINT; foreign-key creation may fail'
  end as preflight_status
from referenced_keys as referenced
left join pg_catalog.pg_namespace as namespace
  on namespace.nspname = referenced.schema_name
left join pg_catalog.pg_class as relation
  on relation.relnamespace = namespace.oid
 and relation.relname = referenced.table_name
 and relation.relkind in ('r', 'p')
left join pg_catalog.pg_attribute as attribute
  on attribute.attrelid = relation.oid
 and attribute.attname = referenced.column_name
 and attribute.attnum > 0
 and not attribute.attisdropped
left join lateral (
  select
    bool_or(constraint_row.contype in ('p', 'u')) as has_primary_or_unique_constraint,
    string_agg(constraint_row.conname, ', ' order by constraint_row.conname) as constraint_names
  from pg_catalog.pg_constraint as constraint_row
  where constraint_row.conrelid = relation.oid
    and constraint_row.contype in ('p', 'u')
    and constraint_row.conkey = array[attribute.attnum]::smallint[]
) as constraint_info on true
order by referenced.table_name;

-- 5. Data-type compatibility for every foreign key added by the migration.
-- Exact type matches are straightforward; differing types are flagged for manual
-- operator-family compatibility review rather than assumed safe.
with foreign_key_columns(
  source_table, source_column, target_table, target_column, source_kind
) as (
  values
    ('project_submissions', 'reviewed_project_id', 'projects', 'id', 'ADD_COLUMN'),
    ('project_submission_private_contacts', 'submission_id', 'project_submissions', 'id', 'CREATED'),
    ('project_notification_recipients', 'project_id', 'projects', 'id', 'CREATED'),
    ('club_member_notification_contacts', 'member_id', 'team_members', 'id', 'CREATED'),
    ('notification_deliveries', 'project_id', 'projects', 'id', 'CREATED'),
    ('notification_deliveries', 'project_submission_id', 'project_submissions', 'id', 'CREATED'),
    ('notification_deliveries', 'team_member_id', 'team_members', 'id', 'CREATED')
)
select
  expected.source_table,
  expected.source_column,
  pg_catalog.format_type(source_column.atttypid, source_column.atttypmod) as actual_source_type,
  expected.target_table,
  expected.target_column,
  pg_catalog.format_type(target_column.atttypid, target_column.atttypmod) as actual_target_type,
  case
    when target_relation.oid is null or target_column.attnum is null
      then 'MISSING TARGET KEY; foreign-key creation cannot be confirmed'
    when source_relation.oid is null and expected.source_kind = 'CREATED'
      then 'SOURCE TABLE ABSENT; migration is expected to create it'
    when source_relation.oid is null
      then 'MISSING SOURCE TABLE'
    when source_column.attnum is null and expected.source_kind = 'ADD_COLUMN'
      then 'SOURCE COLUMN ABSENT; migration adds it as bigint'
    when source_column.attnum is null and expected.source_kind = 'CREATED'
      then 'SOURCE COLUMN MISSING on existing table; migration will not add it'
    when source_column.atttypid = target_column.atttypid
      then 'EXACT TYPE MATCH'
    else 'TYPE DIFFERS; manually verify PostgreSQL foreign-key operator compatibility'
  end as preflight_status
from foreign_key_columns as expected
left join pg_catalog.pg_namespace as source_namespace
  on source_namespace.nspname = 'public'
left join pg_catalog.pg_class as source_relation
  on source_relation.relnamespace = source_namespace.oid
 and source_relation.relname = expected.source_table
 and source_relation.relkind in ('r', 'p')
left join pg_catalog.pg_attribute as source_column
  on source_column.attrelid = source_relation.oid
 and source_column.attname = expected.source_column
 and source_column.attnum > 0
 and not source_column.attisdropped
left join pg_catalog.pg_class as target_relation
  on target_relation.relnamespace = source_namespace.oid
 and target_relation.relname = expected.target_table
 and target_relation.relkind in ('r', 'p')
left join pg_catalog.pg_attribute as target_column
  on target_column.attrelid = target_relation.oid
 and target_column.attname = expected.target_column
 and target_column.attnum > 0
 and not target_column.attisdropped
order by expected.source_table, expected.source_column;

-- 6. Existing triggers on the three requested tables, plus project_team_members.
-- Shows trigger definitions, enabled state, and the trigger function's owner/security mode.
select
  namespace.nspname as table_schema,
  relation.relname as table_name,
  trigger_row.tgname as trigger_name,
  trigger_row.tgenabled as enabled_code,
  pg_catalog.pg_get_triggerdef(trigger_row.oid, true) as trigger_definition,
  function_namespace.nspname || '.' || function_row.proname as trigger_function,
  pg_catalog.pg_get_userbyid(function_row.proowner) as function_owner,
  function_row.prosecdef as function_is_security_definer,
  function_row.proconfig as function_settings
from pg_catalog.pg_trigger as trigger_row
join pg_catalog.pg_class as relation
  on relation.oid = trigger_row.tgrelid
join pg_catalog.pg_namespace as namespace
  on namespace.oid = relation.relnamespace
join pg_catalog.pg_proc as function_row
  on function_row.oid = trigger_row.tgfoid
join pg_catalog.pg_namespace as function_namespace
  on function_namespace.oid = function_row.pronamespace
where namespace.nspname = 'public'
  and relation.relname in ('projects', 'project_submissions', 'team_members', 'project_team_members')
  and not trigger_row.tgisinternal
order by relation.relname, trigger_row.tgname;

-- 7. Existing and migration-managed function signatures.
-- Reports missing dependencies, current owners, return types, SECURITY DEFINER status,
-- function search_path settings, and whether the current role may replace an existing one.
with expected_functions(
  signature, expected_return_type, expected_set_returning,
  expected_security_definer, function_kind
) as (
  values
    ('public.can_manage_civil_projects()', 'boolean', false, true, 'REQUIRED EXISTING AUTHORIZATION HELPER'),
    ('auth.uid()', 'uuid', false, null::boolean, 'REQUIRED AUTH HELPER'),
    ('gen_random_uuid()', 'uuid', false, null::boolean, 'REQUIRED DEFAULT EXPRESSION HELPER'),
    ('public.submit_civil_project_submission(text,text,text,text,text,text,text,text,text,jsonb)', 'bigint', false, true, 'CREATED OR REPLACED'),
    ('public.bump_civil_project_publication_version()', 'trigger', false, true, 'CREATED OR REPLACED'),
    ('public.queue_civil_project_publication_notifications()', 'trigger', false, true, 'CREATED OR REPLACED'),
    ('public.track_civil_project_review_version()', 'trigger', false, true, 'CREATED OR REPLACED'),
    ('public.queue_civil_project_review_notification()', 'trigger', false, true, 'CREATED OR REPLACED'),
    ('public.queue_civil_member_welcome(bigint)', 'void', false, true, 'CREATED OR REPLACED'),
    ('public.require_civil_student_contact_before_activation()', 'trigger', false, true, 'CREATED OR REPLACED'),
    ('public.queue_civil_member_welcome_on_activation()', 'trigger', false, true, 'CREATED OR REPLACED'),
    ('public.replace_civil_project_notification_recipients(bigint,jsonb)', 'void', false, true, 'CREATED OR REPLACED'),
    ('public.claim_civil_notification_delivery(uuid)', 'notification_deliveries', true, true, 'CREATED OR REPLACED'),
    ('public.review_civil_project_submission_with_notifications(bigint,boolean,text,text,text,jsonb)', 'bigint', false, true, 'CREATED OR REPLACED'),
    ('public.review_civil_project_submission(bigint,boolean)', 'bigint', false, true, 'REPLACED REVIEW RPC')
)
select
  expected.signature,
  expected.function_kind,
  function_row.oid is not null as exists_now,
  case
    when function_row.oid is null
      and expected.function_kind like 'REQUIRED%'
      then 'MISSING REQUIRED FUNCTION'
    when function_row.oid is null then 'ABSENT; migration is expected to create it'
    when expected.signature = 'public.claim_civil_notification_delivery(uuid)'
      and not exists (
        select 1
        from pg_catalog.pg_type as return_type
        join pg_catalog.pg_class as return_relation
          on return_relation.oid = return_type.typrelid
        join pg_catalog.pg_namespace as return_namespace
          on return_namespace.oid = return_relation.relnamespace
        where return_type.oid = function_row.prorettype
          and return_namespace.nspname = 'public'
          and return_relation.relname = 'notification_deliveries'
      )
      then 'RETURN TYPE MISMATCH; CREATE OR REPLACE may fail'
    when expected.signature <> 'public.claim_civil_notification_delivery(uuid)'
      and pg_catalog.format_type(function_row.prorettype, null) is distinct from expected.expected_return_type
      then 'RETURN TYPE MISMATCH; CREATE OR REPLACE may fail'
    when function_row.proretset is distinct from expected.expected_set_returning
      then 'SET-RETURNING MISMATCH; CREATE OR REPLACE may fail'
    when expected.expected_security_definer is not null
      and function_row.prosecdef is distinct from expected.expected_security_definer
      then 'SECURITY DEFINER MISMATCH; review before migration'
    else 'PRESENT / SIGNATURE COMPATIBLE'
  end as preflight_status,
  pg_catalog.format_type(function_row.prorettype, null) as actual_return_type,
  function_row.proretset as actual_set_returning,
  pg_catalog.pg_get_userbyid(function_row.proowner) as function_owner,
  function_row.prosecdef as security_definer,
  function_row.proconfig as function_settings,
  case
    when function_row.oid is null then null
    else coalesce(
      pg_catalog.pg_has_role(current_user, function_row.proowner, 'USAGE'),
      false
    ) or current_setting('is_superuser') = 'on'
  end as current_role_can_replace_existing_function,
  function_row.proacl as function_acl
from expected_functions as expected
left join lateral (
  select pg_catalog.to_regprocedure(expected.signature) as oid
) as resolved on true
left join pg_catalog.pg_proc as function_row
  on function_row.oid = resolved.oid
order by expected.function_kind, expected.signature;

-- 8. Effective EXECUTE privileges for key existing/notification functions.
-- Missing Supabase roles are omitted; function owners always retain owner-level rights.
with role_names(role_name) as (
  values ('anon'), ('authenticated'), ('service_role'), ('postgres'), (current_user)
),
target_functions(signature) as (
  values
    ('public.can_manage_civil_projects()'),
    ('auth.uid()'),
    ('public.submit_civil_project_submission(text,text,text,text,text,text,text,text,text,jsonb)'),
    ('public.review_civil_project_submission_with_notifications(bigint,boolean,text,text,text,jsonb)'),
    ('public.review_civil_project_submission(bigint,boolean)'),
    ('public.claim_civil_notification_delivery(uuid)'),
    ('public.replace_civil_project_notification_recipients(bigint,jsonb)')
)
select
  target.signature,
  role_row.rolname as role_name,
  pg_catalog.has_function_privilege(role_row.oid, function_row.oid, 'EXECUTE') as effective_execute,
  function_row.oid is not null as function_exists
from target_functions as target
left join lateral (
  select pg_catalog.to_regprocedure(target.signature) as oid
) as resolved on true
left join pg_catalog.pg_proc as function_row
  on function_row.oid = resolved.oid
join role_names as requested_role on true
join pg_catalog.pg_roles as role_row
  on role_row.rolname = requested_role.role_name
where function_row.oid is not null
order by target.signature, role_row.rolname;

-- Effective EXECUTE privileges for calls made by SECURITY DEFINER functions.
-- These checks use each caller function's owner as the execution identity.
with call_edges(caller_signature, callee_signature, call_reason) as (
  values
    ('public.review_civil_project_submission_with_notifications(bigint,boolean,text,text,text,jsonb)',
     'public.can_manage_civil_projects()', 'Authorization guard'),
    ('public.review_civil_project_submission_with_notifications(bigint,boolean,text,text,text,jsonb)',
     'auth.uid()', 'Record reviewing user'),
    ('public.review_civil_project_submission(bigint,boolean)',
     'public.review_civil_project_submission_with_notifications(bigint,boolean,text,text,text,jsonb)',
     'Compatibility RPC delegates to guarded review RPC'),
    ('public.queue_civil_member_welcome_on_activation()',
     'public.queue_civil_member_welcome(bigint)', 'Welcome queue helper')
)
select
  edge.caller_signature,
  pg_catalog.pg_get_userbyid(caller_function.proowner) as caller_function_owner,
  edge.callee_signature,
  edge.call_reason,
  callee_function.oid is not null as callee_exists,
  case
    when caller_function.oid is null then 'CALLER FUNCTION ABSENT'
    when callee_function.oid is null then 'CALLEE FUNCTION ABSENT'
    when pg_catalog.has_function_privilege(
      caller_function.proowner, callee_function.oid, 'EXECUTE'
    ) then 'EXECUTE AVAILABLE TO CALLER OWNER'
    else 'MISSING EXECUTE FOR CALLER FUNCTION OWNER'
  end as preflight_status
from call_edges as edge
left join lateral (
  select pg_catalog.to_regprocedure(edge.caller_signature) as oid
) as caller_resolved on true
left join pg_catalog.pg_proc as caller_function
  on caller_function.oid = caller_resolved.oid
left join lateral (
  select pg_catalog.to_regprocedure(edge.callee_signature) as oid
) as callee_resolved on true
left join pg_catalog.pg_proc as callee_function
  on callee_function.oid = callee_resolved.oid
order by edge.caller_signature, edge.callee_signature;

-- 9. RLS state for relevant tables.
select
  namespace.nspname as table_schema,
  relation.relname as table_name,
  relation.relrowsecurity as rls_enabled,
  relation.relforcerowsecurity as rls_forced,
  pg_catalog.pg_get_userbyid(relation.relowner) as table_owner
from pg_catalog.pg_class as relation
join pg_catalog.pg_namespace as namespace
  on namespace.oid = relation.relnamespace
where namespace.nspname = 'public'
  and relation.relname in (
    'projects', 'project_submissions', 'team_members', 'project_team_members',
    'project_submission_private_contacts', 'project_notification_recipients',
    'club_member_notification_contacts', 'notification_deliveries'
  )
  and relation.relkind in ('r', 'p')
order by relation.relname;

-- 10. Existing row-level security policies on relevant tables.
-- Policies are listed separately because the migration enables RLS on the four new
-- private tables but does not create policies for them.
select
  policy_row.schemaname,
  policy_row.tablename,
  policy_row.policyname,
  policy_row.permissive,
  policy_row.cmd,
  array_to_string(array(
    select coalesce(role_row.rolname, 'PUBLIC')
    from unnest(policy_row.roles) as listed_role(role_name)
    left join pg_catalog.pg_roles as role_row
      on role_row.rolname = listed_role.role_name
  ), ', ') as policy_roles,
  policy_row.qual as using_expression,
  policy_row.with_check as with_check_expression
from pg_catalog.pg_policies as policy_row
where policy_row.schemaname = 'public'
  and policy_row.tablename in (
    'projects', 'project_submissions', 'team_members', 'project_team_members',
    'project_submission_private_contacts', 'project_notification_recipients',
    'club_member_notification_contacts', 'notification_deliveries'
  )
order by policy_row.tablename, policy_row.policyname;

-- 11. Effective table privileges for Supabase application roles and the current role.
-- Includes current grants on existing tables; migration statements later revoke direct
-- project_submissions writes and grant service_role access to the private queue tables.
with role_names(role_name) as (
  values ('anon'), ('authenticated'), ('service_role'), ('postgres'), (current_user)
),
target_tables(schema_name, table_name) as (
  values
    ('public', 'projects'),
    ('public', 'project_submissions'),
    ('public', 'team_members'),
    ('public', 'project_team_members'),
    ('public', 'project_submission_private_contacts'),
    ('public', 'project_notification_recipients'),
    ('public', 'club_member_notification_contacts'),
    ('public', 'notification_deliveries')
)
select
  target.schema_name,
  target.table_name,
  role_row.rolname as role_name,
  pg_catalog.has_table_privilege(role_row.oid, relation.oid, 'SELECT') as can_select,
  pg_catalog.has_table_privilege(role_row.oid, relation.oid, 'INSERT') as can_insert,
  pg_catalog.has_table_privilege(role_row.oid, relation.oid, 'UPDATE') as can_update,
  pg_catalog.has_table_privilege(role_row.oid, relation.oid, 'DELETE') as can_delete,
  pg_catalog.has_table_privilege(role_row.oid, relation.oid, 'TRUNCATE') as can_truncate,
  pg_catalog.has_table_privilege(role_row.oid, relation.oid, 'REFERENCES') as can_reference,
  pg_catalog.has_table_privilege(role_row.oid, relation.oid, 'TRIGGER') as can_create_trigger
from target_tables as target
left join pg_catalog.pg_namespace as namespace
  on namespace.nspname = target.schema_name
left join pg_catalog.pg_class as relation
  on relation.relnamespace = namespace.oid
 and relation.relname = target.table_name
 and relation.relkind in ('r', 'p')
join role_names as requested_role on true
join pg_catalog.pg_roles as role_row
  on role_row.rolname = requested_role.role_name
where relation.oid is not null
order by target.table_name, role_row.rolname;

-- 12. Direct table ACL entries, including PUBLIC and grant option.
-- Effective privileges above include inherited/default rights; this result shows stored
-- ACL entries for distinguishing direct grants from inherited access.
select
  namespace.nspname as table_schema,
  relation.relname as table_name,
  case
    when acl.grantee = 0 then 'PUBLIC'
    else grantee.rolname
  end as grantee,
  acl.privilege_type,
  acl.is_grantable,
  pg_catalog.pg_get_userbyid(relation.relowner) as table_owner
from pg_catalog.pg_class as relation
join pg_catalog.pg_namespace as namespace
  on namespace.oid = relation.relnamespace
cross join lateral pg_catalog.aclexplode(
  coalesce(relation.relacl, pg_catalog.acldefault('r', relation.relowner))
) as acl
left join pg_catalog.pg_roles as grantee
  on grantee.oid = acl.grantee
where namespace.nspname = 'public'
  and relation.relname in (
    'projects', 'project_submissions', 'team_members', 'project_team_members',
    'project_submission_private_contacts', 'project_notification_recipients',
    'club_member_notification_contacts', 'notification_deliveries'
  )
  and relation.relkind in ('r', 'p')
order by relation.relname, grantee, acl.privilege_type;

-- 13. Sequence discovery and effective sequence privileges.
-- The migration revokes all direct privileges on the project_submissions id sequence
-- from PUBLIC, anon, authenticated, and service_role. Security-definer function owners
-- may still need usage on sequences used by their inserts (notably projects.id).
with sequence_owners(schema_name, table_name, column_name) as (
  values
    ('public', 'projects', 'id'),
    ('public', 'project_submissions', 'id'),
    ('public', 'team_members', 'id'),
    ('public', 'project_team_members', 'id')
)
select
  target.schema_name,
  target.table_name,
  target.column_name,
  pg_catalog.pg_get_serial_sequence(
    format('%I.%I', target.schema_name, target.table_name),
    target.column_name
  ) as owned_sequence,
  case
    when target.table_name = 'project_submissions'
      then 'Migration revokes direct sequence privileges from PUBLIC, anon, authenticated, service_role'
    when target.table_name in ('projects', 'project_team_members')
      then 'Review sequence rights for the owner of the notification review function'
    else 'Inspect if the application or migration functions insert into this table'
  end as review_note
from sequence_owners as target
order by target.table_name;

with sequence_owners(schema_name, table_name, column_name) as (
  values
    ('public', 'projects', 'id'),
    ('public', 'project_submissions', 'id'),
    ('public', 'team_members', 'id'),
    ('public', 'project_team_members', 'id')
),
sequence_rows as (
  select
    target.table_name,
    target.column_name,
    sequence_relation.oid as sequence_oid,
    sequence_namespace.nspname as sequence_schema,
    sequence_relation.relname as sequence_name
  from sequence_owners as target
  join pg_catalog.pg_namespace as table_namespace
    on table_namespace.nspname = target.schema_name
  join pg_catalog.pg_class as table_relation
    on table_relation.relnamespace = table_namespace.oid
   and table_relation.relname = target.table_name
  join pg_catalog.pg_attribute as attribute
    on attribute.attrelid = table_relation.oid
   and attribute.attname = target.column_name
   and attribute.attnum > 0
   and not attribute.attisdropped
  join pg_catalog.pg_depend as dependency
    on dependency.refclassid = 'pg_catalog.pg_class'::regclass
   and dependency.refobjid = table_relation.oid
   and dependency.refobjsubid = attribute.attnum
   and dependency.classid = 'pg_catalog.pg_class'::regclass
   and dependency.deptype in ('a', 'i')
  join pg_catalog.pg_class as sequence_relation
    on sequence_relation.oid = dependency.objid
   and sequence_relation.relkind = 'S'
  join pg_catalog.pg_namespace as sequence_namespace
    on sequence_namespace.oid = sequence_relation.relnamespace
),
relevant_roles as (
  select role_row.oid, role_row.rolname
  from pg_catalog.pg_roles as role_row
  where role_row.rolname in ('anon', 'authenticated', 'service_role', 'postgres', current_user)
  union
  select function_row.proowner, pg_catalog.pg_get_userbyid(function_row.proowner)
  from pg_catalog.pg_proc as function_row
  join pg_catalog.pg_namespace as namespace
    on namespace.oid = function_row.pronamespace
  where namespace.nspname = 'public'
    and function_row.proname in (
      'submit_civil_project_submission',
      'review_civil_project_submission',
      'review_civil_project_submission_with_notifications'
    )
)
select
  sequence.table_name as owning_table,
  sequence.column_name as owning_column,
  sequence.sequence_schema || '.' || sequence.sequence_name as sequence_name,
  role_row.rolname as role_name,
  pg_catalog.has_sequence_privilege(role_row.oid, sequence.sequence_oid, 'USAGE') as can_use,
  pg_catalog.has_sequence_privilege(role_row.oid, sequence.sequence_oid, 'SELECT') as can_select,
  pg_catalog.has_sequence_privilege(role_row.oid, sequence.sequence_oid, 'UPDATE') as can_update,
  case
    when sequence.table_name = 'project_submissions'
      and role_row.rolname in ('anon', 'authenticated', 'service_role')
      then 'Expected migration action: direct privileges revoked'
    when sequence.table_name in ('projects', 'project_team_members')
      then 'Review against SECURITY DEFINER function owner that performs inserts'
    else 'Current effective privileges'
  end as review_note
from sequence_rows as sequence
cross join relevant_roles as role_row
order by sequence.table_name, role_row.rolname;

-- Direct ACL entries on the discovered sequences, including PUBLIC and grant option.
select
  sequence_namespace.nspname as sequence_schema,
  sequence_relation.relname as sequence_name,
  case
    when acl.grantee = 0 then 'PUBLIC'
    else grantee.rolname
  end as grantee,
  acl.privilege_type,
  acl.is_grantable,
  pg_catalog.pg_get_userbyid(sequence_relation.relowner) as sequence_owner
from pg_catalog.pg_class as sequence_relation
join pg_catalog.pg_namespace as sequence_namespace
  on sequence_namespace.oid = sequence_relation.relnamespace
join pg_catalog.pg_depend as dependency
  on dependency.classid = 'pg_catalog.pg_class'::regclass
 and dependency.objid = sequence_relation.oid
 and dependency.deptype in ('a', 'i')
join pg_catalog.pg_class as owning_table
  on owning_table.oid = dependency.refobjid
join pg_catalog.pg_namespace as owning_namespace
  on owning_namespace.oid = owning_table.relnamespace
cross join lateral pg_catalog.aclexplode(
  coalesce(sequence_relation.relacl, pg_catalog.acldefault('S', sequence_relation.relowner))
) as acl
left join pg_catalog.pg_roles as grantee
  on grantee.oid = acl.grantee
where sequence_relation.relkind = 'S'
  and owning_namespace.nspname = 'public'
  and owning_table.relname in (
    'projects', 'project_submissions', 'team_members', 'project_team_members'
  )
order by owning_table.relname, sequence_relation.relname, grantee, acl.privilege_type;

-- 14. Existing check/unique/foreign-key constraints on affected tables.
-- Review status and member checks against values inserted or set by the migration.
select
  namespace.nspname as table_schema,
  relation.relname as table_name,
  constraint_row.conname as constraint_name,
  constraint_row.contype as constraint_type,
  pg_catalog.pg_get_constraintdef(constraint_row.oid, true) as constraint_definition,
  constraint_row.convalidated as is_validated
from pg_catalog.pg_constraint as constraint_row
join pg_catalog.pg_class as relation
  on relation.oid = constraint_row.conrelid
join pg_catalog.pg_namespace as namespace
  on namespace.oid = relation.relnamespace
where namespace.nspname = 'public'
  and relation.relname in (
    'projects', 'project_submissions', 'team_members', 'project_team_members',
    'project_submission_private_contacts', 'project_notification_recipients',
    'club_member_notification_contacts', 'notification_deliveries'
  )
order by relation.relname, constraint_row.conname;

-- 15. Existing index definitions on migration-created tables.
-- CREATE TABLE IF NOT EXISTS and CREATE INDEX IF NOT EXISTS do not reconcile a
-- pre-existing object with a different definition.
select
  namespace.nspname as index_schema,
  expected.index_name,
  expected.table_name as expected_table,
  existing_relation.relname as existing_relation_name,
  existing_index.indrelid::regclass::text as existing_index_table,
  existing_relation.oid is not null as name_exists,
  case
    when existing_relation.oid is null then 'ABSENT; migration is expected to create index'
    when existing_index.indrelid = expected_table.oid then 'EXISTS on expected table; verify definition'
    else 'NAME COLLISION on another relation; IF NOT EXISTS may skip expected index'
  end as preflight_status,
  case
    when existing_index.indexrelid is not null
      then pg_catalog.pg_get_indexdef(existing_relation.oid)
    else null
  end as existing_index_definition
from (
  values
    ('project_notification_recipients_email_idx', 'project_notification_recipients'),
    ('notification_deliveries_status_created_idx', 'notification_deliveries'),
    ('notification_deliveries_project_idx', 'notification_deliveries'),
    ('notification_deliveries_member_idx', 'notification_deliveries')
) as expected(index_name, table_name)
left join pg_catalog.pg_namespace as namespace
  on namespace.nspname = 'public'
left join pg_catalog.pg_class as expected_table
  on expected_table.relnamespace = namespace.oid
 and expected_table.relname = expected.table_name
 and expected_table.relkind in ('r', 'p')
left join pg_catalog.pg_class as existing_relation
  on existing_relation.relnamespace = namespace.oid
 and existing_relation.relname = expected.index_name
left join pg_catalog.pg_index as existing_index
  on existing_index.indexrelid = existing_relation.oid
order by expected.index_name;

-- 16. Dependencies on the two retained legacy contact columns.
-- Existing values are retained and copied to private notification contacts when available.
-- Direct table access is restricted by database permissions; dependency results are informational.
select
  dependent.schema_name,
  dependent.object_type,
  dependent.object_name,
  dependent.dependency_type,
  dependent.full_description
from (
  select
    identified.type as object_type,
    identified.schema as schema_name,
    identified.name as object_name,
    identified.identity as description,
    dependency.deptype as dependency_type,
    pg_catalog.pg_describe_object(
      dependency.classid, dependency.objid, dependency.objsubid
    ) as full_description
  from pg_catalog.pg_depend as dependency
  join pg_catalog.pg_class as source_table
    on source_table.oid = dependency.refobjid
  join pg_catalog.pg_namespace as source_namespace
    on source_namespace.oid = source_table.relnamespace
  join pg_catalog.pg_attribute as source_column
    on source_column.attrelid = source_table.oid
   and source_column.attnum = dependency.refobjsubid
   and not source_column.attisdropped
  cross join lateral pg_catalog.pg_identify_object(
    dependency.classid, dependency.objid, dependency.objsubid
  ) as identified
  where dependency.refclassid = 'pg_catalog.pg_class'::regclass
    and source_namespace.nspname = 'public'
    and source_table.relname = 'project_submissions'
    and source_column.attname in ('submitter_name', 'submitter_email')
) as dependent
order by dependent.schema_name, dependent.object_name;

-- 17. Migration-role DDL prerequisites and role RLS-bypass attributes.
-- This does not prove that the migration will succeed; it reports ownership and schema
-- privileges visible to the role that ran this check.
select
  current_user as migration_role,
  role_row.rolsuper as is_superuser,
  role_row.rolbypassrls as bypasses_rls,
  pg_catalog.has_schema_privilege(current_user, namespace.oid, 'USAGE') as has_public_schema_usage,
  pg_catalog.has_schema_privilege(current_user, namespace.oid, 'CREATE') as has_public_schema_create
from pg_catalog.pg_roles as role_row
cross join pg_catalog.pg_namespace as namespace
where role_row.rolname = current_user
  and namespace.nspname = 'public';

select
  relation.relname as table_name,
  pg_catalog.pg_get_userbyid(relation.relowner) as table_owner,
  pg_catalog.pg_has_role(current_user, relation.relowner, 'USAGE') as current_role_has_owner_membership,
  role_row.rolsuper as current_role_is_superuser,
  case
    when role_row.rolsuper
      or pg_catalog.pg_has_role(current_user, relation.relowner, 'USAGE')
      then 'OWNER-LEVEL DDL ACCESS INDICATED'
    else 'INSUFFICIENT/UNVERIFIED OWNERSHIP; ALTER/TRIGGER operation may fail'
  end as preflight_status
from pg_catalog.pg_class as relation
join pg_catalog.pg_namespace as namespace
  on namespace.oid = relation.relnamespace
join pg_catalog.pg_roles as role_row
  on role_row.rolname = current_user
where namespace.nspname = 'public'
  and relation.relname in ('projects', 'project_submissions', 'team_members')
  and relation.relkind in ('r', 'p')
order by relation.relname;

-- 18. Key Supabase role attributes and existence of referenced helper functions.
-- service_role normally needs BYPASSRLS for the server-side queue/contact workflow.
select
  role_row.rolname,
  role_row.rolsuper,
  role_row.rolbypassrls,
  role_row.rolcanlogin
from pg_catalog.pg_roles as role_row
where role_row.rolname in ('anon', 'authenticated', 'service_role', 'postgres', current_user)
order by role_row.rolname;

-- 19. Final focused blocker list for required schemas/helpers.
select
  'public schema' as dependency,
  exists (
    select 1 from pg_catalog.pg_namespace where nspname = 'public'
  ) as exists_now,
  'Required for all public tables/functions in the migration' as why_checked
union all
select
  'auth.uid()',
  pg_catalog.to_regprocedure('auth.uid()') is not null,
  'Required by the review RPC to record auth.uid()'
union all
select
  'public.can_manage_civil_projects()',
  pg_catalog.to_regprocedure('public.can_manage_civil_projects()') is not null,
  'Required by the guarded project-review RPC'
union all
select
  'gen_random_uuid()',
  pg_catalog.to_regprocedure('gen_random_uuid()') is not null,
  'Required as the notification_deliveries.id default'
union all
select
  'pg_get_serial_sequence(text,text)',
  pg_catalog.to_regprocedure('pg_catalog.pg_get_serial_sequence(text,text)') is not null,
  'Required by the migration sequence-revocation block'
order by dependency;

-- End of read-only preflight. Review all result sets before deciding whether to apply
-- notifications-migration.sql. This script makes no safety determination by itself.
