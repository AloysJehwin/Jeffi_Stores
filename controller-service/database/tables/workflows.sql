-- controller-service: tables. Load order comes from infra/scripts/db-files.mjs.

-- Workflows (infra/docs/plans/OUTREACH_WORKFLOWS.md): n8n-style graphs of typed nodes. A workflow keeps an editable draft graph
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
    audience text DEFAULT 'lead',                      -- deprecated: unused since 2026-12; dropped by a later migration
    status text NOT NULL DEFAULT 'draft',
    draft_graph jsonb NOT NULL DEFAULT '{"nodes": [], "edges": []}',
    current_version_id uuid,
    webhook_token_hash text,
    settings jsonb NOT NULL DEFAULT '{}',              -- WorkflowSettings: retention, error workflow, alerts, limits, variables
    created_by text,
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    updated_at timestamp with time zone NOT NULL DEFAULT now(),
    archived_at timestamp with time zone,
    -- WP1.5: versions
    draft_rev integer NOT NULL DEFAULT 0,              -- raised on every draft write; PATCH sends the one it edited
    draft_saved_by text,                               -- who made the last draft write (shown on a conflict)
    -- WP2.3: webhook test URL
    test_listen_until timestamp with time zone,        -- a POST to the trigger's /test URL is captured as the sample until then
    test_sample jsonb,                                 -- the last captured call { body, headers, at }
    -- WP4.3: organise
    tags text[] NOT NULL DEFAULT '{}',                 -- free labels for the list filter
    folder text                                        -- one folder name, NULL = none
);

CREATE TABLE IF NOT EXISTS public.workflow_versions (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    workflow_id uuid NOT NULL,
    version integer NOT NULL,
    graph jsonb NOT NULL,
    validation jsonb NOT NULL DEFAULT '{}',
    created_by text,
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    note text                                          -- WP1.5: optional note given at publish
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
    execution_id uuid,                                 -- the execution that started it (NULL for event, webhook and list-trigger runs)
    is_test boolean NOT NULL DEFAULT false,            -- started by a test execution (pinned outputs apply only here)
    is_dry boolean NOT NULL DEFAULT false,             -- WP3.2: a dry run sends nothing (channel nodes render what they would send)
    parent_run_id uuid,                                -- the run this one re-runs
    admitted_at timestamp with time zone,              -- when it passed the workflow's concurrency and rate limits (its first step)
    lease_token uuid,                                  -- fencing token set by claim(); every write of an advancer carries it
    advance_errors integer NOT NULL DEFAULT 0,         -- consecutive advances that threw; 5 fails the run
    last_advance_error text,
    annotation jsonb,                                  -- WP3.4: { note?, tags?, by, at }; an annotated run is kept past retention
    meta jsonb                                         -- WP3.4: searchable key-values saved by run.meta nodes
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
    finished_at timestamp with time zone,
    seq integer,                                       -- the run's step count when this node ran; ties log lines to the step
    attempt integer NOT NULL DEFAULT 1,                -- 2.. for a node's retries
    branch_id uuid                                     -- the parallel branch that ran it; NULL outside a fork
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
    dry boolean NOT NULL DEFAULT false,                -- WP3.2: a dry test execution, nothing is sent
    repeat text,                                       -- NULL | daily | weekly
    parent_id uuid,                                    -- the execution a repeat came from
    error text,
    skipped jsonb NOT NULL DEFAULT '[]',               -- [{ row, reason }] for subjects that could not start (first 200)
    skipped_count integer NOT NULL DEFAULT 0,
    created_by text,
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    started_at timestamp with time zone,
    finished_at timestamp with time zone
);

-- Everything a run did, line by line: node start and end, branch decisions, outbound HTTP and tool calls (secrets
-- redacted), events in and out, retries and errors with stacks. Deleted with the run (retention.ts).
CREATE SEQUENCE IF NOT EXISTS public.workflow_run_logs_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1;

CREATE TABLE IF NOT EXISTS public.workflow_run_logs (
    id bigint DEFAULT nextval('public.workflow_run_logs_id_seq'::regclass) NOT NULL,
    run_id uuid NOT NULL,
    workflow_id uuid NOT NULL,
    seq integer,                                       -- workflow_steps.seq of the step it belongs to; NULL for run-level lines
    node_id text,
    level text NOT NULL DEFAULT 'info',                -- debug | info | warn | error
    kind text NOT NULL,                                -- run | node | branch | http | tool | event | message | wait | retry | admission | error | log | call
    message text NOT NULL,
    data jsonb,
    duration_ms integer,
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    dedupe_key text                                    -- lines from replayable sources (call events) are written once
);

-- One row: platform-wide workflow settings (retention of finished runs and their logs, failure alerts, the cleanup).
CREATE TABLE IF NOT EXISTS public.workflow_settings (
    id text NOT NULL DEFAULT 'global',
    retention_days integer NOT NULL DEFAULT 30,
    alert_on_failure boolean NOT NULL DEFAULT false,
    error_workflow_id uuid,                            -- WP2.4: runs this workflow when any workflow's run fails (a workflow's own setting wins)
    last_cleanup_at timestamp with time zone,
    last_cleanup jsonb,
    updated_by text,
    updated_at timestamp with time zone NOT NULL DEFAULT now()
);

-- Items engine (infra/docs/plans/WORKFLOWS_N8N_FULL_PARITY.md): each node run's full items, and the run's stack under key '__state',
-- kept off the run row so long item lists don't bloat it.
CREATE TABLE IF NOT EXISTS public.workflow_run_data (
    run_id uuid NOT NULL,
    key text NOT NULL,                                 -- node id, or '__state'
    run_index integer DEFAULT 0 NOT NULL,
    data jsonb NOT NULL,
    bytes integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

-- n8n static data: kept across executions per workflow ('global') or per node ('node:<id>').
CREATE TABLE IF NOT EXISTS public.workflow_static_data (
    workflow_id uuid NOT NULL,
    scope text NOT NULL,
    data jsonb DEFAULT '{}'::jsonb NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);
