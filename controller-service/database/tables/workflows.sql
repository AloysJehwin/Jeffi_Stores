-- controller-service: tables. Load order comes from scripts/db-files.mjs.

-- Workflows (docs/plans/OUTREACH_WORKFLOWS.md): n8n-style graphs of typed nodes. A workflow keeps an editable draft graph
-- and publishes immutable versions; a run is one subject (a contact, customer, order...) going through one version, a
-- step is one node execution (the run's log). In the tenant set so every store DB and the flagship DB have them; the
-- outreach engine runs scope 'outreach' with subject_type 'contact' (subject_id = outreach_contacts.id, platform-only,
-- so there is no foreign key on it).

CREATE TABLE IF NOT EXISTS public.workflows (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    tenant_id uuid,
    scope text NOT NULL DEFAULT 'outreach',
    slug text NOT NULL,
    name text NOT NULL,
    description text,
    audience text DEFAULT 'lead',                      -- scope 'outreach' only: lead | shopper
    status text NOT NULL DEFAULT 'draft',
    draft_graph jsonb NOT NULL DEFAULT '{"nodes": [], "edges": []}',
    current_version_id uuid,
    webhook_token_hash text,
    created_by text,
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    updated_at timestamp with time zone NOT NULL DEFAULT now(),
    archived_at timestamp with time zone
);

CREATE TABLE IF NOT EXISTS public.workflow_versions (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    workflow_id uuid NOT NULL,
    version integer NOT NULL,
    graph jsonb NOT NULL,
    validation jsonb NOT NULL DEFAULT '{}',
    created_by text,
    created_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.workflow_runs (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    workflow_id uuid NOT NULL,
    version_id uuid NOT NULL,
    subject_type text NOT NULL,
    subject_id text,                                   -- text so uuids and other ids fit; NULL only for subject_type 'none'
    status text NOT NULL DEFAULT 'running',
    current_node_id text,
    context jsonb NOT NULL DEFAULT '{"trigger": {"kind": "manual", "data": {}}, "vars": {}, "nodes": {}}',
    wait jsonb,
    wake_at timestamp with time zone,
    lease_until timestamp with time zone,              -- a claim lease: one cron or event caller advances a run at a time
    source text NOT NULL DEFAULT 'manual',
    source_ref text,
    outcome text,
    error text,
    steps integer NOT NULL DEFAULT 0,
    started_at timestamp with time zone NOT NULL DEFAULT now(),
    updated_at timestamp with time zone NOT NULL DEFAULT now(),
    finished_at timestamp with time zone,
    execution_id uuid                                  -- the execution that started it (NULL for event, webhook and list-trigger runs)
);

CREATE SEQUENCE IF NOT EXISTS public.workflow_steps_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1;

CREATE TABLE IF NOT EXISTS public.workflow_steps (
    id bigint DEFAULT nextval('public.workflow_steps_id_seq'::regclass) NOT NULL,
    run_id uuid NOT NULL,
    node_id text NOT NULL,
    node_type text NOT NULL,
    status text NOT NULL,
    port text,
    input jsonb,
    output jsonb,
    error text,
    started_at timestamp with time zone NOT NULL DEFAULT now(),
    finished_at timestamp with time zone
);

-- An execution starts one published version for a set of subjects with the inputs the workflow needs: rows typed or
-- uploaded, or a list. Test and production run the same way; a test takes at most 5 subjects. Runs are created in
-- batches by the cron (started counts them); a repeat makes the next occurrence when this one has started everyone.
CREATE TABLE IF NOT EXISTS public.workflow_executions (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    workflow_id uuid NOT NULL,
    version_id uuid,
    mode text NOT NULL,                                -- test | production
    status text NOT NULL DEFAULT 'scheduled',
    source jsonb NOT NULL DEFAULT '{"kind": "rows"}',  -- {kind: 'rows'} | {kind: 'list', listId}
    inputs jsonb NOT NULL DEFAULT '[]',                -- kind 'rows': one object per subject
    total integer NOT NULL DEFAULT 0,
    started integer NOT NULL DEFAULT 0,
    cursor text,                                       -- kind 'list': the last contact id started
    scheduled_at timestamp with time zone NOT NULL DEFAULT now(),
    repeat text,                                       -- NULL | daily | weekly
    parent_id uuid,                                    -- the execution a repeat came from
    error text,
    created_by text,
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    started_at timestamp with time zone,
    finished_at timestamp with time zone
);
