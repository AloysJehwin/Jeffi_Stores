-- The event inbox: every event for a waiting run is stored before it is delivered, so an event that arrives while the run
-- is mid-advance, or just before it parks, is neither lost nor delivered twice (workflows/engine/events.ts, inbox.ts).
-- pending: not delivered yet (retried at next_attempt_at); unmatched: no run waited, kept until next_attempt_at (15 min)
-- for a run that parks late; delivered / expired are final. Deleted after 7 days (retention.ts).
CREATE SEQUENCE IF NOT EXISTS public.workflow_events_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1;

CREATE TABLE IF NOT EXISTS public.workflow_events (
    id bigint DEFAULT nextval('public.workflow_events_id_seq'::regclass) NOT NULL,
    kind text NOT NULL,                                -- a WorkflowEventKind
    subject_type text NOT NULL,
    subject_id text,                                   -- NULL for subject_type 'none'
    data jsonb NOT NULL DEFAULT '{}',
    dedupe_key text,                                   -- a provider's id for the event; a redelivery is a no-op
    status text NOT NULL DEFAULT 'pending',            -- pending | delivered | unmatched | expired
    run_id uuid,                                       -- the run it resumed
    attempts integer NOT NULL DEFAULT 0,
    next_attempt_at timestamp with time zone,
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    delivered_at timestamp with time zone
);
