-- WP2.3: one row per active trigger.schedule: when it fires next. The worker claims due rows with FOR UPDATE SKIP LOCKED,
-- starts the run (source_ref sched:<node>:<fire time>, once per fire) and moves next_at to the next future slot
-- (workflows/schedules.ts). Rows follow the published version and the workflow's status (syncSchedules).
CREATE TABLE IF NOT EXISTS public.workflow_schedules (
    workflow_id uuid NOT NULL,
    node_id text NOT NULL,                             -- the trigger.schedule node
    spec jsonb NOT NULL,                               -- { mode: interval | daily | weekly | cron, every, unit, time, days, cron }
    tz text NOT NULL DEFAULT 'Asia/Kolkata',
    next_at timestamp with time zone NOT NULL,
    last_at timestamp with time zone,
    active boolean NOT NULL DEFAULT true
);
