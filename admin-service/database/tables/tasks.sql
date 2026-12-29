-- admin-service: tables. Load order comes from infra/scripts/db-files.mjs.
-- Tasks (/admin/tasks): one issue tracker for the whole store. Projects with keys (OPS-42), a workflow per project,
-- sprints, links, comments, attachments, time logs, watchers and history. CRM follow-ups, auto-tasks and team-hub
-- hand-offs are issues too (customer_tasks and team_tasks moved here, 2026-12-21). People are admins.

--
-- Name: task_projects; Type: TABLE; Schema: public; Owner: -
-- name NULL: the default project, named in the viewer's language. issue_seq hands out issue numbers.
-- settings: board options (swimlanes, quick filters, card fields).
--

CREATE TABLE public.task_projects (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    key character varying(10) NOT NULL,
    name character varying(120),
    description text,
    lead_id uuid,
    default_assignee_id uuid,
    issue_seq integer DEFAULT 0 NOT NULL,
    is_default boolean DEFAULT false NOT NULL,
    settings jsonb DEFAULT '{}'::jsonb NOT NULL,
    archived_at timestamp with time zone,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: task_statuses; Type: TABLE; Schema: public; Owner: -
-- A project's workflow, one row per board column. category todo | in_progress | done decides what counts as open.
-- key: a built-in status (todo, in_progress, review, done) shown in the viewer's language until renamed (name set).
--

CREATE TABLE public.task_statuses (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    key character varying(24),
    name character varying(60),
    category character varying(12) NOT NULL,
    "position" integer DEFAULT 0 NOT NULL,
    wip_limit integer,
    color character varying(16),
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: task_transitions; Type: TABLE; Schema: public; Owner: -
-- Allowed moves. A status with no row here as from_status_id may move to any status.
--

CREATE TABLE public.task_transitions (
    project_id uuid NOT NULL,
    from_status_id uuid NOT NULL,
    to_status_id uuid NOT NULL
);


--
-- Name: task_components; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.task_components (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    name character varying(80) NOT NULL,
    description text,
    lead_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: task_sprints; Type: TABLE; Schema: public; Owner: -
-- state planned | active | closed; one active sprint per project.
--

CREATE TABLE public.task_sprints (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    name character varying(120) NOT NULL,
    goal text,
    state character varying(10) DEFAULT 'planned'::character varying NOT NULL,
    start_date date,
    end_date date,
    started_at timestamp with time zone,
    completed_at timestamp with time zone,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: tasks; Type: TABLE; Schema: public; Owner: -
-- One issue. tasks_before_write fills project_id, number and rank, and keeps status (pending | in_progress |
-- completed | cancelled, what older code reads and writes) in step with status_id's category.
-- user_id: the customer it is about. created_by is the reporter. due_at: an exact time when one was given.
-- rank orders issues on boards and the backlog (lower first). source_kind/source_ref_id: auto-task dedup key.
-- channel_id/message_id: the team-hub message it was handed off from.
--

CREATE TABLE public.tasks (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid,
    number integer,
    type character varying(10) DEFAULT 'task'::character varying NOT NULL,
    title character varying(255) NOT NULL,
    description text,
    status_id uuid,
    status character varying(16) DEFAULT 'pending'::character varying NOT NULL,
    resolution character varying(16),
    priority character varying(16) DEFAULT 'medium'::character varying NOT NULL,
    assigned_to uuid,
    created_by uuid,
    parent_id uuid,
    sprint_id uuid,
    rank double precision,
    labels text[] DEFAULT '{}'::text[] NOT NULL,
    component_ids uuid[] DEFAULT '{}'::uuid[] NOT NULL,
    due_date date,
    due_at timestamp with time zone,
    start_date date,
    estimate_minutes integer,
    remaining_minutes integer,
    spent_minutes integer DEFAULT 0 NOT NULL,
    story_points numeric(6,1),
    user_id uuid,
    source_kind character varying(64),
    source_ref_id character varying(128),
    auto_created boolean DEFAULT false NOT NULL,
    channel_id uuid,
    message_id uuid,
    due_notified_on date,
    completed_at timestamp with time zone,
    completed_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: task_records; Type: TABLE; Schema: public; Owner: -
-- Store records an issue is about: order | customer | product | invoice | quotation (any team-hub record kind).
-- Only kind and id are kept; cards are built per viewer from the live row.
--

CREATE TABLE public.task_records (
    task_id uuid NOT NULL,
    kind character varying(24) NOT NULL,
    record_id uuid NOT NULL,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: task_links; Type: TABLE; Schema: public; Owner: -
-- kind blocks | relates | duplicates | clones, read from from_task_id ("A blocks B"); the other side shows the inverse.
--

CREATE TABLE public.task_links (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    from_task_id uuid NOT NULL,
    to_task_id uuid NOT NULL,
    kind character varying(12) NOT NULL,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: task_comments; Type: TABLE; Schema: public; Owner: -
-- mentions: the admins @mentioned in body.
--

CREATE TABLE public.task_comments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    task_id uuid NOT NULL,
    author_id uuid,
    body text NOT NULL,
    mentions uuid[] DEFAULT '{}'::uuid[] NOT NULL,
    edited_at timestamp with time zone,
    deleted_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: task_attachments; Type: TABLE; Schema: public; Owner: -
-- storage_key: the object key in the store's bucket (private; readers get short-lived signed links).
--

CREATE TABLE public.task_attachments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    task_id uuid NOT NULL,
    comment_id uuid,
    uploaded_by uuid,
    name character varying(255) NOT NULL,
    storage_key text NOT NULL,
    content_type character varying(120),
    size_bytes bigint,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: task_worklogs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.task_worklogs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    task_id uuid NOT NULL,
    admin_id uuid,
    minutes integer NOT NULL,
    started_at timestamp with time zone DEFAULT now() NOT NULL,
    note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: task_watchers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.task_watchers (
    task_id uuid NOT NULL,
    admin_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: task_activity; Type: TABLE; Schema: public; Owner: -
-- The issue's history. kind: created | field | comment | attachment | link | worklog | record | watcher.
-- field/old_value/new_value for a field change (ids as text; the UI resolves names).
--

CREATE TABLE public.task_activity (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    task_id uuid NOT NULL,
    actor_id uuid,
    kind character varying(16) NOT NULL,
    field character varying(32),
    old_value text,
    new_value text,
    meta jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: task_reminders; Type: TABLE; Schema: public; Owner: -
-- "Remind me": one admin, one time. sent_at is stamped when the cron delivers it.
--

CREATE TABLE public.task_reminders (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    task_id uuid NOT NULL,
    admin_id uuid NOT NULL,
    remind_at timestamp with time zone NOT NULL,
    note character varying(255),
    sent_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: task_preferences; Type: TABLE; Schema: public; Owner: -
-- Per admin: which task events reach them by email (the bell always gets them), the daily digest, their dashboard
-- gadgets and last board view. digest_sent_on keeps the digest to once a day.
--

CREATE TABLE public.task_preferences (
    admin_id uuid NOT NULL,
    email_assign boolean DEFAULT true NOT NULL,
    email_mention boolean DEFAULT true NOT NULL,
    email_comment boolean DEFAULT true NOT NULL,
    email_status boolean DEFAULT false NOT NULL,
    email_due boolean DEFAULT true NOT NULL,
    digest boolean DEFAULT true NOT NULL,
    digest_hour smallint DEFAULT 9 NOT NULL,
    digest_sent_on date,
    dashboard jsonb DEFAULT '{}'::jsonb NOT NULL,
    board jsonb DEFAULT '{}'::jsonb NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);
