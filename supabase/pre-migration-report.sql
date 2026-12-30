-- Civil Club NMIT notifications migration: consolidated read-only preflight report.
-- Run this single query in Supabase SQL Editor. It returns one result set with one row
-- per check and does not change database state.
--
-- A status describes only the catalog state visible to the executing role. Absence of
-- an object marked ADD_COLUMN/CREATED may be expected; existing incompatible objects
-- and missing BASELINE dependencies need review. No status asserts that the migration
-- is safe to apply.

with
expected_tables(schema_name, table_name, object_kind, notes) as (
  values
    ('public', 'projects', 'BASELINE', 'Existing project records'),
    ('public', 'project_submissions', 'BASELINE', 'Existing public project submissions'),
    ('public', 'team_members', 'BASELINE', 'Existing club members'),
    ('public', 'project_team_members', 'BASELINE', 'Existing public project team records'),
    ('public', 'project_submission_private_contacts', 'CREATED', 'Private submission contacts'),
    ('public', 'project_notification_recipients', 'CREATED', 'Private project notification recipients'),
    ('public', 'club_member_notification_contacts', 'CREATED', 'Private member email contacts'),
    ('public', 'notification_deliveries', 'CREATED', 'Per-recipient notification queue/history')
),
target_roles(role_name) as (
  select role_name
  from (
    values ('anon'::text), ('authenticated'), ('service_role'), ('postgres'), (current_user::text)
  ) as requested(role_name)
  union
  select pg_catalog.pg_get_userbyid(function_row.proowner)::text
  from pg_catalog.pg_proc as function_row
  join pg_catalog.pg_namespace as namespace
    on namespace.oid = function_row.pronamespace
  where namespace.nspname = 'public'
    and function_row.proname in (
      'submit_civil_project_submission',
      'review_civil_project_submission',
      'review_civil_project_submission_with_notifications',
      'queue_civil_member_welcome_on_activation',
      'queue_civil_member_welcome'
    )
),
expected_columns(
  schema_name, table_name, column_name, expected_type,
  object_kind, expected_not_null, notes
) as (
  values
    ('public', 'projects', 'id', 'bigint', 'BASELINE', null::boolean, 'Project key and foreign-key target'),
    ('public', 'projects', 'title', 'text', 'BASELINE', null::boolean, 'Project and notification title'),
    ('public', 'projects', 'category', 'text', 'BASELINE', null::boolean, 'Copied from submission'),
    ('public', 'projects', 'description', 'text', 'BASELINE', null::boolean, 'Copied from submission'),
    ('public', 'projects', 'technologies', 'text', 'BASELINE', null::boolean, 'Copied from submission'),
    ('public', 'projects', 'cover_image_url', 'text', 'BASELINE', null::boolean, 'Copied from submission'),
    ('public', 'projects', 'demonstration_video_url', 'text', 'BASELINE', null::boolean, 'Copied from submission'),
    ('public', 'projects', 'github_url', 'text', 'BASELINE', null::boolean, 'Copied from submission'),
    ('public', 'projects', 'live_url', 'text', 'BASELINE', null::boolean, 'Copied from submission'),
    ('public', 'projects', 'status', 'text', 'BASELINE', null::boolean, 'Set when a submission is approved'),
    ('public', 'projects', 'submission_status', 'text', 'BASELINE', null::boolean, 'Approval state checked at publication'),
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
),
table_state as (
  select
    expected.schema_name,
    expected.table_name,
    expected.object_kind,
    expected.notes,
    relation.oid,
    relation.relowner,
    relation.relkind,
    relation.relrowsecurity,
    relation.relforcerowsecurity
  from expected_tables as expected
  left join pg_catalog.pg_namespace as namespace
    on namespace.nspname = expected.schema_name
  left join pg_catalog.pg_class as relation
    on relation.relnamespace = namespace.oid
   and relation.relname = expected.table_name
   and relation.relkind in ('r', 'p')
),
column_state as (
  select
    expected.*,
    relation.oid as relation_oid,
    attribute.attnum,
    attribute.atttypid,
    attribute.atttypmod,
    attribute.attnotnull,
    attribute.attidentity,
    pg_catalog.format_type(attribute.atttypid, attribute.atttypmod) as actual_type,
    pg_catalog.pg_get_expr(default_value.adbin, default_value.adrelid) as actual_default,
    case
      when relation.oid is null and expected.object_kind in ('CREATED', 'ADD_COLUMN')
        then 'TABLE ABSENT; migration is expected to create table and column'
      when relation.oid is null then 'MISSING BASELINE TABLE'
      when attribute.attnum is null and expected.object_kind = 'ADD_COLUMN'
        then 'COLUMN ABSENT; migration adds it'
      when attribute.attnum is null and expected.object_kind = 'CREATED'
        then 'MISSING COLUMN on existing CREATE TABLE IF NOT EXISTS table; migration will not add it'
      when attribute.attnum is null then 'MISSING REQUIRED BASELINE COLUMN'
      when expected.expected_type is not null
        and pg_catalog.format_type(attribute.atttypid, attribute.atttypmod)
            is distinct from expected.expected_type
        then 'TYPE MISMATCH; migration does not repair this column'
      when expected.expected_not_null is not null
        and attribute.attnotnull is distinct from expected.expected_not_null
        then 'NULLABILITY MISMATCH; migration may not repair this column'
      else 'PRESENT'
    end as status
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
  left join pg_catalog.pg_attrdef as default_value
    on default_value.adrelid = relation.oid
   and default_value.adnum = attribute.attnum
),
referenced_keys(schema_name, table_name, column_name) as (
  values
    ('public', 'projects', 'id'),
    ('public', 'project_submissions', 'id'),
    ('public', 'team_members', 'id')
),
key_state as (
  select
    referenced.table_name,
    referenced.column_name,
    relation.oid as relation_oid,
    attribute.attnum,
    constraint_info.constraint_names,
    coalesce(constraint_info.has_key, false) as has_key,
    case
      when relation.oid is null then 'TABLE MISSING'
      when attribute.attnum is null then 'COLUMN MISSING'
      when coalesce(constraint_info.has_key, false) then 'PRIMARY/UNIQUE CONSTRAINT PRESENT'
      else 'MISSING PRIMARY/UNIQUE CONSTRAINT; foreign-key creation may fail'
    end as status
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
      bool_or(constraint_row.contype in ('p', 'u')) as has_key,
      string_agg(constraint_row.conname, ', ' order by constraint_row.conname) as constraint_names
    from pg_catalog.pg_constraint as constraint_row
    where constraint_row.conrelid = relation.oid
      and constraint_row.contype in ('p', 'u')
      and constraint_row.conkey = array[attribute.attnum]::smallint[]
  ) as constraint_info on true
),
foreign_key_columns(source_table, source_column, target_table, target_column, source_kind) as (
  values
    ('project_submissions', 'reviewed_project_id', 'projects', 'id', 'ADD_COLUMN'),
    ('project_submission_private_contacts', 'submission_id', 'project_submissions', 'id', 'CREATED'),
    ('project_notification_recipients', 'project_id', 'projects', 'id', 'CREATED'),
    ('club_member_notification_contacts', 'member_id', 'team_members', 'id', 'CREATED'),
    ('notification_deliveries', 'project_id', 'projects', 'id', 'CREATED'),
    ('notification_deliveries', 'project_submission_id', 'project_submissions', 'id', 'CREATED'),
    ('notification_deliveries', 'team_member_id', 'team_members', 'id', 'CREATED')
),
foreign_key_state as (
  select
    expected.*,
    source_relation.oid as source_relation_oid,
    source_column.atttypid as source_type_oid,
    pg_catalog.format_type(source_column.atttypid, source_column.atttypmod) as source_type,
    target_relation.oid as target_relation_oid,
    target_column.atttypid as target_type_oid,
    pg_catalog.format_type(target_column.atttypid, target_column.atttypmod) as target_type,
    case
      when target_relation.oid is null or target_column.attnum is null
        then 'MISSING TARGET KEY; foreign-key creation cannot be confirmed'
      when source_relation.oid is null and expected.source_kind = 'CREATED'
        then 'SOURCE TABLE ABSENT; migration is expected to create it'
      when source_relation.oid is null then 'MISSING SOURCE TABLE'
      when source_column.attnum is null and expected.source_kind = 'ADD_COLUMN'
        then 'SOURCE COLUMN ABSENT; migration adds it as bigint'
      when source_column.attnum is null and expected.source_kind = 'CREATED'
        then 'SOURCE COLUMN MISSING on existing table; migration will not add it'
      when source_column.atttypid = target_column.atttypid then 'EXACT TYPE MATCH'
      else 'TYPE DIFFERS; verify PostgreSQL foreign-key operator compatibility'
    end as status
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
),
unique_requirements(schema_name, table_name, column_name, object_kind, reason) as (
  values
    ('public', 'projects', 'id', 'BASELINE', 'Referenced primary/unique key'),
    ('public', 'project_submissions', 'id', 'BASELINE', 'Referenced primary/unique key'),
    ('public', 'team_members', 'id', 'BASELINE', 'Referenced primary/unique key'),
    ('public', 'project_submission_private_contacts', 'submission_id', 'CREATED', 'ON CONFLICT submission_id target'),
    ('public', 'notification_deliveries', 'event_key', 'CREATED', 'Idempotent ON CONFLICT event_key target'),
    ('public', 'club_member_notification_contacts', 'member_id', 'CREATED', 'Member-contact upsert key')
),
unique_state as (
  select
    expected.*,
    relation.oid as relation_oid,
    attribute.attnum,
    pg_catalog.format_type(attribute.atttypid, attribute.atttypmod) as actual_type,
    coalesce(constraint_info.has_constraint, false) as has_constraint,
    coalesce(index_info.has_unique_index, false) as has_unique_index,
    constraint_info.names as constraint_names,
    case
      when relation.oid is null and expected.object_kind = 'CREATED'
        then 'TABLE ABSENT; migration will create key with table'
      when relation.oid is null then 'MISSING BASELINE TABLE'
      when attribute.attnum is null then 'MISSING KEY COLUMN'
      when coalesce(constraint_info.has_constraint, false)
        or coalesce(index_info.has_unique_index, false)
        then 'UNIQUE/PRIMARY KEY PRESENT'
      else 'MISSING UNIQUE/PRIMARY KEY; upsert or foreign-key operation may fail'
    end as status
  from unique_requirements as expected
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
  left join lateral (
    select
      bool_or(constraint_row.contype in ('p', 'u')) as has_constraint,
      string_agg(constraint_row.conname, ', ' order by constraint_row.conname) as names
    from pg_catalog.pg_constraint as constraint_row
    where constraint_row.conrelid = relation.oid
      and constraint_row.contype in ('p', 'u')
      and constraint_row.conkey = array[attribute.attnum]::smallint[]
  ) as constraint_info on true
  left join lateral (
    select bool_or(
      index_row.indisunique
      and index_row.indisvalid
      and index_row.indpred is null
      and index_row.indexprs is null
      and index_row.indnkeyatts = 1
      and index_row.indkey[0] = attribute.attnum
    ) as has_unique_index
    from pg_catalog.pg_index as index_row
    where index_row.indrelid = relation.oid
  ) as index_info on true
),
expected_functions(signature, expected_return_type, expected_set_returning, expected_security_definer, function_kind) as (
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
),
function_state as (
  select
    expected.*,
    function_row.oid,
    function_row.proowner,
    function_row.prorettype,
    function_row.proretset,
    function_row.prosecdef,
    function_row.proconfig,
    function_row.proacl,
    pg_catalog.pg_get_function_arguments(function_row.oid) as actual_arguments,
    pg_catalog.format_type(function_row.prorettype, null) as actual_return_type,
    case
      when function_row.oid is null and expected.function_kind like 'REQUIRED%'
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
    end as status
  from expected_functions as expected
  left join lateral (
    select pg_catalog.to_regprocedure(expected.signature) as oid
  ) as resolved on true
  left join pg_catalog.pg_proc as function_row
    on function_row.oid = resolved.oid
),
call_edges(caller_signature, callee_signature, call_reason) as (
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
),
trigger_tables(schema_name, table_name) as (
  values
    ('public', 'projects'),
    ('public', 'project_submissions'),
    ('public', 'team_members'),
    ('public', 'project_team_members')
),
policy_tables(schema_name, table_name) as (
  values
    ('public', 'projects'),
    ('public', 'project_submissions'),
    ('public', 'team_members'),
    ('public', 'project_team_members'),
    ('public', 'project_submission_private_contacts'),
    ('public', 'project_notification_recipients'),
    ('public', 'club_member_notification_contacts'),
    ('public', 'notification_deliveries')
),
sequence_targets(schema_name, table_name, column_name) as (
  values
    ('public', 'projects', 'id'),
    ('public', 'project_submissions', 'id'),
    ('public', 'team_members', 'id'),
    ('public', 'project_team_members', 'id')
),
sequence_state as (
  select
    target.*,
    pg_catalog.pg_get_serial_sequence(
      format('%I.%I', target.schema_name, target.table_name),
      target.column_name
    ) as sequence_name,
    pg_catalog.to_regclass(pg_catalog.pg_get_serial_sequence(
      format('%I.%I', target.schema_name, target.table_name),
      target.column_name
    )) as sequence_oid
  from sequence_targets as target
),
expected_indexes(index_name, table_name) as (
  values
    ('project_notification_recipients_email_idx', 'project_notification_recipients'),
    ('notification_deliveries_status_created_idx', 'notification_deliveries'),
    ('notification_deliveries_project_idx', 'notification_deliveries'),
    ('notification_deliveries_member_idx', 'notification_deliveries')
),
legacy_column_dependencies as (
  select
    identified.type as object_type,
    identified.schema as schema_name,
    identified.name as object_name,
    identified.identity as identity,
    dependency.deptype,
    pg_catalog.pg_describe_object(
      dependency.classid, dependency.objid, dependency.objsubid
    ) as full_description,
    source_column.attname as source_column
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
)
select
  'DATABASE'::text as category,
  current_database()::text as object_name,
  'INSPECTED'::text as status,
  concat_ws(
    '; ',
    'checked as role ' || current_user,
    'PostgreSQL ' || current_setting('server_version'),
    'search_path=' || current_setting('search_path')
  ) as details

union all

select
  'TABLE',
  table_state.schema_name || '.' || table_state.table_name,
  case
    when table_state.oid is not null then 'PRESENT'
    when table_state.object_kind = 'CREATED' then 'ABSENT; migration is expected to create it'
    else 'MISSING BASELINE TABLE; potential migration blocker'
  end,
  concat_ws(
    '; ',
    table_state.object_kind,
    table_state.notes,
    'owner=' || pg_catalog.pg_get_userbyid(table_state.relowner),
    'relkind=' || table_state.relkind::text
  )
from table_state

union all

select
  'COLUMN',
  column_state.schema_name || '.' || column_state.table_name || '.' || column_state.column_name,
  column_state.status,
  concat_ws(
    '; ',
    column_state.object_kind,
    column_state.notes,
    'actual_type=' || column_state.actual_type,
    case
      when column_state.attnum is null then null
      when column_state.attnotnull then 'actual_nullability=NOT NULL'
      else 'actual_nullability=NULLABLE'
    end,
    'expected_type=' || column_state.expected_type,
    case
      when column_state.expected_not_null is null then null
      when column_state.expected_not_null then 'expected_nullability=NOT NULL'
      else 'expected_nullability=NULLABLE'
    end,
    'default=' || column_state.actual_default,
    'identity=' || nullif(column_state.attidentity::text, '')
  )
from column_state

union all

select
  'REFERENCED KEY',
  'public.' || key_state.table_name || '.' || key_state.column_name,
  key_state.status,
  concat_ws(
    '; ',
    'constraint_names=' || key_state.constraint_names,
    'single-column primary/unique constraint required for migration foreign keys'
  )
from key_state

union all

select
  'UNIQUE KEY',
  'public.' || unique_state.table_name || '.' || unique_state.column_name,
  unique_state.status,
  concat_ws(
    '; ',
    unique_state.reason,
    'actual_type=' || unique_state.actual_type,
    'constraint_names=' || unique_state.constraint_names,
    'unique_index_present=' || unique_state.has_unique_index
  )
from unique_state

union all

select
  'FOREIGN KEY TYPE',
  'public.' || foreign_key_state.source_table || '.' || foreign_key_state.source_column
    || ' -> public.' || foreign_key_state.target_table || '.' || foreign_key_state.target_column,
  foreign_key_state.status,
  concat_ws(
    '; ',
    'source_type=' || foreign_key_state.source_type,
    'target_type=' || foreign_key_state.target_type
  )
from foreign_key_state

union all

select
  'TRIGGER',
  trigger_tables.schema_name || '.' || trigger_tables.table_name
    || coalesce('.' || trigger_row.tgname, ''),
  case
    when table_state.oid is null then 'TABLE MISSING'
    when trigger_row.oid is null then 'NO NON-INTERNAL TRIGGERS FOUND'
    else 'EXISTING TRIGGER'
  end,
  case
    when trigger_row.oid is null then 'No non-internal trigger is currently visible for this table'
    else concat_ws(
      '; ',
      pg_catalog.pg_get_triggerdef(trigger_row.oid, true),
      'enabled=' || trigger_row.tgenabled::text,
      'function=' || function_namespace.nspname || '.' || function_row.proname,
      'owner=' || pg_catalog.pg_get_userbyid(function_row.proowner),
      'SECURITY DEFINER=' || function_row.prosecdef,
      'function_settings=' || function_row.proconfig::text
    )
  end
from trigger_tables
left join table_state
  on table_state.schema_name = trigger_tables.schema_name
 and table_state.table_name = trigger_tables.table_name
left join pg_catalog.pg_namespace as table_namespace
  on table_namespace.nspname = trigger_tables.schema_name
left join pg_catalog.pg_class as relation
  on relation.relnamespace = table_namespace.oid
 and relation.relname = trigger_tables.table_name
 and relation.relkind in ('r', 'p')
left join pg_catalog.pg_trigger as trigger_row
  on trigger_row.tgrelid = relation.oid
 and not trigger_row.tgisinternal
left join pg_catalog.pg_proc as function_row
  on function_row.oid = trigger_row.tgfoid
left join pg_catalog.pg_namespace as function_namespace
  on function_namespace.oid = function_row.pronamespace

union all

select
  'FUNCTION',
  function_state.signature,
  function_state.status,
  concat_ws(
    '; ',
    function_state.function_kind,
    'return_type=' || function_state.actual_return_type,
    'arguments=' || function_state.actual_arguments,
    'returns_set=' || function_state.proretset,
    'owner=' || pg_catalog.pg_get_userbyid(function_state.proowner),
    'SECURITY DEFINER=' || function_state.prosecdef,
    'settings=' || function_state.proconfig::text,
    'ACL=' || function_state.proacl::text,
    'current_role_can_replace=' || case
      when function_state.oid is null then null
      else (
        coalesce(pg_catalog.pg_has_role(current_user, function_state.proowner, 'USAGE'), false)
        or current_setting('is_superuser') = 'on'
      )::text
    end
  )
from function_state

union all

select
  'FUNCTION CALL PERMISSION',
  edge.caller_signature || ' -> ' || edge.callee_signature,
  case
    when caller_function.oid is null then 'CALLER FUNCTION ABSENT'
    when callee_function.oid is null then 'CALLEE FUNCTION ABSENT'
    when pg_catalog.has_function_privilege(caller_function.proowner, callee_function.oid, 'EXECUTE')
      then 'EXECUTE AVAILABLE TO CALLER OWNER'
    else 'MISSING EXECUTE FOR CALLER FUNCTION OWNER'
  end,
  concat_ws(
    '; ',
    edge.call_reason,
    'caller_owner=' || pg_catalog.pg_get_userbyid(caller_function.proowner),
    'callee_owner=' || pg_catalog.pg_get_userbyid(callee_function.proowner)
  )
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

union all

select
  'FUNCTION EXECUTE',
  function_state.signature || ' for role ' || role_row.rolname,
  case
    when function_state.oid is null then 'FUNCTION ABSENT'
    when pg_catalog.has_function_privilege(role_row.oid, function_state.oid, 'EXECUTE')
      then 'EXECUTE GRANTED EFFECTIVELY'
    else 'EXECUTE NOT GRANTED EFFECTIVELY'
  end,
  concat_ws(
    '; ',
    'function_owner=' || pg_catalog.pg_get_userbyid(function_state.proowner),
    'SECURITY DEFINER=' || function_state.prosecdef
  )
from function_state
cross join target_roles as requested_role
join pg_catalog.pg_roles as role_row
  on role_row.rolname = requested_role.role_name
where function_state.signature in (
  'public.can_manage_civil_projects()',
  'auth.uid()',
  'public.submit_civil_project_submission(text,text,text,text,text,text,text,text,text,jsonb)',
  'public.review_civil_project_submission_with_notifications(bigint,boolean,text,text,text,jsonb)',
  'public.review_civil_project_submission(bigint,boolean)',
  'public.claim_civil_notification_delivery(uuid)',
  'public.replace_civil_project_notification_recipients(bigint,jsonb)'
)

union all

select
  'RLS',
  policy_tables.schema_name || '.' || policy_tables.table_name,
  case
    when relation.oid is null then 'TABLE ABSENT'
    when relation.relrowsecurity then 'RLS ENABLED'
    else 'RLS DISABLED'
  end,
  concat_ws(
    '; ',
    'forced=' || relation.relforcerowsecurity,
    'owner=' || pg_catalog.pg_get_userbyid(relation.relowner)
  )
from policy_tables
left join pg_catalog.pg_namespace as namespace
  on namespace.nspname = policy_tables.schema_name
left join pg_catalog.pg_class as relation
  on relation.relnamespace = namespace.oid
 and relation.relname = policy_tables.table_name
 and relation.relkind in ('r', 'p')

union all

select
  'RLS POLICY',
  policy_tables.schema_name || '.' || policy_tables.table_name
    || coalesce('.' || policy_row.policyname, ''),
  case
    when relation.oid is null then 'TABLE ABSENT'
    when policy_row.policyname is null then 'NO POLICIES FOUND'
    else 'POLICY PRESENT'
  end,
  case
    when policy_row.policyname is null then 'No policy row is currently visible'
    else concat_ws(
      '; ',
      'permissive=' || policy_row.permissive,
      'command=' || policy_row.cmd,
      'roles=' || array_to_string(array(
        select coalesce(role_row.rolname, 'PUBLIC')
        from unnest(policy_row.roles) as listed_role(role_name)
        left join pg_catalog.pg_roles as role_row
          on role_row.rolname = listed_role.role_name
      ), ', '),
      'USING=' || policy_row.qual,
      'WITH CHECK=' || policy_row.with_check
    )
  end
from policy_tables
left join pg_catalog.pg_namespace as namespace
  on namespace.nspname = policy_tables.schema_name
left join pg_catalog.pg_class as relation
  on relation.relnamespace = namespace.oid
 and relation.relname = policy_tables.table_name
 and relation.relkind in ('r', 'p')
left join pg_catalog.pg_policies as policy_row
  on policy_row.schemaname = policy_tables.schema_name
 and policy_row.tablename = policy_tables.table_name

union all

select
  'TABLE PRIVILEGE',
  table_state.schema_name || '.' || table_state.table_name || ' for role ' || role_row.rolname,
  case
    when table_state.oid is null then 'TABLE ABSENT'
    else 'EFFECTIVE PRIVILEGES'
  end,
  case
    when table_state.oid is null then table_state.object_kind || '; table not present'
    else concat_ws(
      '; ',
      'SELECT=' || pg_catalog.has_table_privilege(role_row.oid, table_state.oid, 'SELECT'),
      'INSERT=' || pg_catalog.has_table_privilege(role_row.oid, table_state.oid, 'INSERT'),
      'UPDATE=' || pg_catalog.has_table_privilege(role_row.oid, table_state.oid, 'UPDATE'),
      'DELETE=' || pg_catalog.has_table_privilege(role_row.oid, table_state.oid, 'DELETE'),
      'TRUNCATE=' || pg_catalog.has_table_privilege(role_row.oid, table_state.oid, 'TRUNCATE'),
      'REFERENCES=' || pg_catalog.has_table_privilege(role_row.oid, table_state.oid, 'REFERENCES'),
      'TRIGGER=' || pg_catalog.has_table_privilege(role_row.oid, table_state.oid, 'TRIGGER')
    )
  end
from table_state
cross join target_roles as requested_role
join pg_catalog.pg_roles as role_row
  on role_row.rolname = requested_role.role_name

union all

select
  'TABLE ACL',
  namespace.nspname || '.' || relation.relname || ' for ' ||
    case when acl.grantee = 0 then 'PUBLIC' else grantee.rolname end,
  acl.privilege_type,
  concat_ws(
    '; ',
    'grantable=' || acl.is_grantable,
    'owner=' || pg_catalog.pg_get_userbyid(relation.relowner)
  )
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

union all

select
  'SEQUENCE',
  sequence_state.schema_name || '.' || sequence_state.table_name || '.' || sequence_state.column_name,
  case
    when sequence_state.sequence_oid is null then 'NO OWNED SEQUENCE FOUND'
    else 'OWNED SEQUENCE FOUND'
  end,
  concat_ws(
    '; ',
    'sequence=' || sequence_state.sequence_name,
    case
      when sequence_state.table_name = 'project_submissions'
        then 'migration revokes direct sequence privileges from PUBLIC, anon, authenticated, service_role'
      when sequence_state.table_name in ('projects', 'project_team_members')
        then 'review rights for the SECURITY DEFINER function owner that inserts rows'
      else 'inspect application inserts and sequence ownership'
    end
  )
from sequence_state

union all

select
  'SEQUENCE PRIVILEGE',
  sequence_state.sequence_name || ' for role ' || role_row.rolname,
  case
    when sequence_state.sequence_oid is null then 'NO OWNED SEQUENCE FOUND'
    else 'EFFECTIVE PRIVILEGES'
  end,
  case
    when sequence_state.sequence_oid is null then 'No sequence privilege can be evaluated'
    else concat_ws(
      '; ',
      'USAGE=' || pg_catalog.has_sequence_privilege(role_row.oid, sequence_state.sequence_oid, 'USAGE'),
      'SELECT=' || pg_catalog.has_sequence_privilege(role_row.oid, sequence_state.sequence_oid, 'SELECT'),
      'UPDATE=' || pg_catalog.has_sequence_privilege(role_row.oid, sequence_state.sequence_oid, 'UPDATE'),
      'sequence_owner=' || pg_catalog.pg_get_userbyid(sequence_relation.relowner)
    )
  end
from sequence_state
cross join target_roles as requested_role
join pg_catalog.pg_roles as role_row
  on role_row.rolname = requested_role.role_name
left join pg_catalog.pg_class as sequence_relation
  on sequence_relation.oid = sequence_state.sequence_oid

union all

select
  'SEQUENCE ACL',
  sequence_namespace.nspname || '.' || sequence_relation.relname || ' for ' ||
    case when acl.grantee = 0 then 'PUBLIC' else grantee.rolname end,
  acl.privilege_type,
  concat_ws(
    '; ',
    'grantable=' || acl.is_grantable,
    'owner=' || pg_catalog.pg_get_userbyid(sequence_relation.relowner)
  )
from sequence_state
join pg_catalog.pg_class as sequence_relation
  on sequence_relation.oid = sequence_state.sequence_oid
join pg_catalog.pg_namespace as sequence_namespace
  on sequence_namespace.oid = sequence_relation.relnamespace
cross join lateral pg_catalog.aclexplode(
  coalesce(sequence_relation.relacl, pg_catalog.acldefault('S', sequence_relation.relowner))
) as acl
left join pg_catalog.pg_roles as grantee
  on grantee.oid = acl.grantee

union all

select
  'CONSTRAINT',
  namespace.nspname || '.' || relation.relname || '.' || constraint_row.conname,
  case when constraint_row.convalidated then 'VALIDATED' else 'NOT VALIDATED' end,
  pg_catalog.pg_get_constraintdef(constraint_row.oid, true)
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

union all

select
  'INDEX',
  'public.' || expected.index_name,
  case
    when existing_relation.oid is null then 'ABSENT; migration is expected to create index'
    when existing_index.indrelid = expected_table.oid then 'EXISTS on expected table; verify definition'
    else 'NAME COLLISION on another relation; IF NOT EXISTS may skip expected index'
  end,
  concat_ws(
    '; ',
    'expected_table=' || expected.table_name,
    'existing_relation=' || existing_relation.relname,
    'existing_index_table=' || existing_index.indrelid::regclass::text,
    case
      when existing_index.indexrelid is not null
        then pg_catalog.pg_get_indexdef(existing_relation.oid)
      else null
    end
  )
from expected_indexes as expected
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

union all

select
  'LEGACY COLUMN DEPENDENCY',
  'public.project_submissions.' || legacy_column_dependencies.source_column,
  'CATALOG DEPENDENCY FOUND; columns and values are retained; direct table access is restricted',
  concat_ws(
    '; ',
    legacy_column_dependencies.object_type,
    legacy_column_dependencies.schema_name,
    legacy_column_dependencies.object_name,
    legacy_column_dependencies.identity,
    legacy_column_dependencies.full_description,
    'dependency_type=' || legacy_column_dependencies.deptype::text
  )
from legacy_column_dependencies

union all

select
  'LEGACY COLUMN DEPENDENCY',
  'public.project_submissions.' || legacy_column.column_name,
  'NO CATALOG-TRACKED DEPENDENCY FOUND; columns and values are retained',
  'Contacts are copied to the private contacts table when available; direct table access is restricted'
from (
  values ('submitter_name'::text), ('submitter_email'::text)
) as legacy_column(column_name)
where not exists (
  select 1
  from legacy_column_dependencies
  where legacy_column_dependencies.source_column = legacy_column.column_name
)

union all

select
  'DDL PRIVILEGE',
  'public schema for role ' || current_user,
  case
    when pg_catalog.has_schema_privilege(current_user, namespace.oid, 'CREATE')
      then 'SCHEMA CREATE AVAILABLE'
    else 'SCHEMA CREATE NOT AVAILABLE; function/table creation may fail'
  end,
  concat_ws(
    '; ',
    'USAGE=' || pg_catalog.has_schema_privilege(current_user, namespace.oid, 'USAGE'),
    'CREATE=' || pg_catalog.has_schema_privilege(current_user, namespace.oid, 'CREATE')
  )
from pg_catalog.pg_namespace as namespace
where namespace.nspname = 'public'

union all

select
  'DDL OWNERSHIP',
  'public.' || relation.relname || ' for role ' || current_user,
  case
    when role_row.rolsuper
      or pg_catalog.pg_has_role(current_user, relation.relowner, 'USAGE')
      then 'OWNER-LEVEL DDL ACCESS INDICATED'
    else 'INSUFFICIENT/UNVERIFIED OWNERSHIP; ALTER/TRIGGER operation may fail'
  end,
  concat_ws(
    '; ',
    'table_owner=' || pg_catalog.pg_get_userbyid(relation.relowner),
    'owner_membership=' || pg_catalog.pg_has_role(current_user, relation.relowner, 'USAGE'),
    'current_role_is_superuser=' || role_row.rolsuper
  )
from pg_catalog.pg_class as relation
join pg_catalog.pg_namespace as namespace
  on namespace.oid = relation.relnamespace
join pg_catalog.pg_roles as role_row
  on role_row.rolname = current_user
where namespace.nspname = 'public'
  and relation.relname in ('projects', 'project_submissions', 'team_members')
  and relation.relkind in ('r', 'p')

union all

select
  'ROLE',
  role_row.rolname,
  'ROLE ATTRIBUTES',
  concat_ws(
    '; ',
    'superuser=' || role_row.rolsuper,
    'bypassrls=' || role_row.rolbypassrls,
    'canlogin=' || role_row.rolcanlogin
  )
from pg_catalog.pg_roles as role_row
where role_row.rolname in ('anon', 'authenticated', 'service_role', 'postgres', current_user)

union all

select
  'REQUIRED HELPER',
  helper.signature,
  case
    when function_row.oid is null then 'MISSING REQUIRED FUNCTION'
    else 'FUNCTION PRESENT'
  end,
  concat_ws(
    '; ',
    helper.reason,
    'return_type=' || pg_catalog.format_type(function_row.prorettype, null),
    'owner=' || pg_catalog.pg_get_userbyid(function_row.proowner),
    'SECURITY DEFINER=' || function_row.prosecdef
  )
from (
  values
    ('auth.uid()', 'Required to record the reviewing authenticated user'),
    ('public.can_manage_civil_projects()', 'Required to authorize project review'),
    ('gen_random_uuid()', 'Required for notification_deliveries.id default'),
    ('pg_catalog.pg_get_serial_sequence(text,text)', 'Required by the sequence revocation block')
) as helper(signature, reason)
left join lateral (
  select pg_catalog.to_regprocedure(helper.signature) as oid
) as resolved on true
left join pg_catalog.pg_proc as function_row
  on function_row.oid = resolved.oid

order by category, object_name, status, details;
