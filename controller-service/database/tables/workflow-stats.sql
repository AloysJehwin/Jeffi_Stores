-- WP4.2: one row per workflow and business day (Asia/Kolkata), rolled up hourly from workflow_runs / workflow_steps
-- (workflows/insights.ts). Retention deletes the runs, so these rows are the only history; kept 400 days (retention.ts).
CREATE TABLE IF NOT EXISTS public.workflow_stats_daily (
    workflow_id uuid NOT NULL,
    day date NOT NULL,
    started integer NOT NULL DEFAULT 0,
    completed integer NOT NULL DEFAULT 0,
    failed integer NOT NULL DEFAULT 0,
    cancelled integer NOT NULL DEFAULT 0,
    p50_ms integer,                                    -- duration of the day's finished runs
    p95_ms integer,
    steps integer NOT NULL DEFAULT 0,
    errors jsonb NOT NULL DEFAULT '[]',                -- top 10 [{ nodeId, nodeType, error, count }] among failed steps
    updated_at timestamp with time zone NOT NULL DEFAULT now()
);
