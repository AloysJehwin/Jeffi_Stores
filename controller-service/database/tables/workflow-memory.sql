-- WP4.4: conversation memory per subject (a rolling summary plus the last turns), read and written by memory.* and ai.tool_agent.

CREATE TABLE IF NOT EXISTS public.workflow_memory (
    subject_type text NOT NULL,                        -- 'contact', or 'none' with a key the workflow chose
    subject_id text NOT NULL,
    key text NOT NULL DEFAULT '',                      -- optional memory name per subject
    summary text,                                      -- older turns folded into text
    turns jsonb NOT NULL DEFAULT '[]',                 -- [{ role: 'user' | 'assistant', text, at }]
    updated_at timestamp with time zone NOT NULL DEFAULT now()
);
