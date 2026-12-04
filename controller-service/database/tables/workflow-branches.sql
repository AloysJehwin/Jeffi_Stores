-- Parallel branches (flow.parallel / flow.merge). A run gets rows here only when it forks; until then it runs on
-- workflow_runs.current_node_id alone, so runs in flight need nothing. One row per branch, every write in the same
-- transaction as the run's own save (workflows/engine/branches.ts, drive.ts).
-- running: has a cursor and is stepped in turn; waiting: parked on an event (wait) or until wake_at; arrived: reached its
-- merge, output kept; joining: forked again, waits for its own branches; ended: reached an End (parallel without a merge);
-- done: consumed by its merge; cancelled: stopped by the merge ('first' or N), a failure or the run's end.
CREATE TABLE IF NOT EXISTS public.workflow_run_branches (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    run_id uuid NOT NULL,
    parent_branch_id uuid,                             -- the branch that forked this one; NULL when the run itself did
    fork_node_id text NOT NULL,                        -- the flow.parallel node
    fork_seq integer NOT NULL,                         -- the run's step count at the fork: one fork execution of a looping node
    exit text NOT NULL,                                -- the parallel's exit this branch left by
    node_id text,                                      -- the branch's cursor (its merge once it arrived)
    status text NOT NULL DEFAULT 'running',
    wait jsonb,
    wake_at timestamp with time zone,
    output jsonb,                                      -- the last output of the branch: what its merge hands on
    deadline_at timestamp with time zone,              -- the merge's time limit, the same on every branch of one fork
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    finished_at timestamp with time zone
);
