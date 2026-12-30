-- Role-driven team access (controller-service/src/lib/team-access/provisioning) and the members' activity in the
-- systems it gives access to. infra/docs/plans/TEAM_ACCESS_PROVISIONING_PLAN.md.

-- Per system (github, azure, aws, and certificate for the rotation sweep): off (nothing), dry_run (plan shown, nothing
-- changes), live (the plan runs). No row = dry_run.
CREATE TABLE IF NOT EXISTS public.team_access_settings (
    system text NOT NULL,
    mode text DEFAULT 'dry_run' NOT NULL,
    updated_by uuid,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

-- A member's activity in GitHub, Azure or AWS, cached by the team_activity cron.
CREATE TABLE IF NOT EXISTS public.team_activity_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    system text NOT NULL,
    external_id text NOT NULL,
    occurred_at timestamp with time zone NOT NULL,
    actor text NOT NULL,
    action text NOT NULL,
    target text,
    summary text NOT NULL,
    source_ip text,
    details jsonb DEFAULT '{}'::jsonb NOT NULL,
    fetched_at timestamp with time zone DEFAULT now() NOT NULL
);

-- Where each activity source got to (source: a repo, a resource group, a region).
CREATE TABLE IF NOT EXISTS public.team_activity_cursors (
    system text NOT NULL,
    source text NOT NULL,
    last_event_at timestamp with time zone,
    last_run_at timestamp with time zone,
    last_error text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);
