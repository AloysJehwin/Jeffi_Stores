-- WP2.3: workflow runs can start from a schedule or an inbound message. The release diff does not replace a changed
-- CHECK, so the constraint is dropped and added again (constraints.sql carries the same end state).
ALTER TABLE public.workflow_runs DROP CONSTRAINT IF EXISTS workflow_runs_source_check;
ALTER TABLE ONLY public.workflow_runs ADD CONSTRAINT workflow_runs_source_check CHECK ((source = ANY (ARRAY['manual'::text, 'list'::text, 'event'::text, 'webhook'::text, 'test'::text, 'schedule'::text, 'message'::text])));
