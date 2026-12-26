-- Team WhatsApp: the support timeline of each lead, one per phone, on the Team WhatsApp number (tenant_messaging_senders
-- audience 'team'): the workflow's and AI's sends, the lead's replies, the team's messages and notes, and the AI calls
-- (lib/team-whatsapp). A team member can take the lead over from the workflow and hand it back.
CREATE TABLE IF NOT EXISTS public.team_wa_conversations (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    phone text NOT NULL,                                  -- E.164
    contact_id uuid,                                      -- the outreach contact this phone is (outreach_contacts)
    contact_name text,
    status text NOT NULL DEFAULT 'open',
    assignee_role text,                                   -- the team (controller role) it is handed to
    assignee_id uuid,                                     -- the member (controller_users), when one is named
    handoff_reason text,
    handoff_run_id uuid,                                  -- the workflow run whose hand-off opened it
    handoff_at timestamp with time zone,
    taken_over_at timestamp with time zone,              -- set while a team member has taken the lead over: the workflow's WhatsApp steps wait
    taken_over_by uuid,                                   -- controller_users
    consent_at timestamp with time zone,                  -- a member confirmed they agreed to be written to (Support → New conversation)
    consent_by uuid,                                      -- controller_users: who confirmed it
    wa_window_expires_at timestamp with time zone,        -- 24 h after their last message: free text until then
    last_message_at timestamp with time zone,
    last_inbound_at timestamp with time zone,
    last_preview text,
    unread integer NOT NULL DEFAULT 0,
    last_read_at timestamp with time zone,
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.team_wa_messages (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    conversation_id uuid NOT NULL,
    direction text NOT NULL,                              -- in | out
    kind text NOT NULL DEFAULT 'text',                    -- text | media | template | note | system | call
    sender_kind text NOT NULL DEFAULT 'customer',         -- who sent it: customer | team | workflow | ai | system
    body text,
    template_slug text,
    media jsonb,                                          -- {kind, mime, name, size, ref}: ref is the provider's media id or the stored key
    provider text,
    provider_message_id text,
    status text,                                          -- queued | sent | delivered | read | failed | received | captured
    error text,
    author_id uuid,                                       -- controller_users, for out and note
    author_name text,
    workflow_id uuid,                                     -- the workflow and run a workflow or AI send came from (no FK: runs are pruned)
    run_id uuid,
    call_id uuid,                                         -- an AI call entry (outreach_calls)
    outreach_message_id uuid,                             -- the outreach_messages row this mirrors, so a send is recorded once
    meta jsonb,                                           -- a call entry's duration, outcome and flags
    created_at timestamp with time zone NOT NULL DEFAULT now()
);
