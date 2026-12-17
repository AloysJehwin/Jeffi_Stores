--
-- The controller assistant's chats (controller-service/src/lib/controller-agent): one conversation per controller member,
-- private to them. Mirrors admin_agent_conversations / admin_agent_messages, keyed to controller_users instead of admins.
--
CREATE TABLE IF NOT EXISTS public.controller_agent_conversations (
    id              uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id         uuid NOT NULL,                                  -- controller_users.id
    title           character varying(160),
    context         jsonb DEFAULT '{}'::jsonb NOT NULL,             -- the page it was started from
    channel         character varying(16) DEFAULT 'web' NOT NULL,
    created_at      timestamp with time zone DEFAULT now() NOT NULL,
    updated_at      timestamp with time zone DEFAULT now() NOT NULL,
    last_message_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS public.controller_agent_messages (
    id               uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id          uuid NOT NULL,
    conversation_id  uuid NOT NULL,
    role             character varying(20) NOT NULL,                -- user|assistant
    content          text,
    tool_calls       jsonb DEFAULT '[]'::jsonb NOT NULL,
    ui_blocks        jsonb DEFAULT '[]'::jsonb NOT NULL,
    proposed_actions jsonb DEFAULT '[]'::jsonb NOT NULL,            -- empty until the assistant gets write tools
    pickers          jsonb DEFAULT '[]'::jsonb NOT NULL,
    created_at       timestamp with time zone DEFAULT now() NOT NULL
);
