--
-- The controller's owner inbox (controller-service/src/lib/owner-support, docs/CONTROLLER_SUPPORT.md): store owners'
-- conversations with the platform team, keyed by owner and store. Sources: the flagship's ecom WhatsApp number, mail
-- to help@reply.<domain>, and the Help chat in the ecom dashboard. Replies go back over the channel the owner last used.
--
CREATE TABLE IF NOT EXISTS public.owner_support_conversations (
    id                    uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    owner_id              uuid,                                     -- null: a contact we couldn't match to an owner
    tenant_id             uuid,                                     -- the store it is about; null until known
    channel               character varying(16) NOT NULL,           -- whatsapp|email|chat: where the owner last wrote
    subject               character varying(255),
    contact_name          character varying(200),
    contact_phone         character varying(20),
    contact_email         character varying(255),
    status                character varying(16) NOT NULL DEFAULT 'open', -- open|pending|resolved
    assignee_controller_user_id uuid,                               -- controller_users.id, never admins.id (no FK yet: see foreign-keys.sql)
    reply_token           character varying(32) NOT NULL,           -- help+<token>@reply.<domain> answers come back here
    wa_window_expires_at  timestamp with time zone,                 -- 24h after the owner's last WhatsApp
    last_email_message_id character varying(255),                   -- the owner's last mail, answered with In-Reply-To
    unread_count          integer NOT NULL DEFAULT 0,               -- owner messages since the team last opened it
    last_message_at       timestamp with time zone,
    last_owner_message_at timestamp with time zone,
    resolved_at           timestamp with time zone,
    created_at            timestamp with time zone NOT NULL DEFAULT now(),
    updated_at            timestamp with time zone NOT NULL DEFAULT now()
);

-- Messages both ways plus internal notes (kind = note: never sent, never shown to the owner).
CREATE TABLE IF NOT EXISTS public.owner_support_messages (
    id                    uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    conversation_id       uuid NOT NULL,
    sender                character varying(16) NOT NULL,           -- owner|admin|system
    kind                  character varying(16) NOT NULL DEFAULT 'message', -- message|note
    channel               character varying(16) NOT NULL,           -- whatsapp|email|chat
    body                  text NOT NULL,
    author_controller_user_id uuid,                                 -- controller_users.id of a team author; null until controller users exist
    author_name           character varying(200),
    status                character varying(16) NOT NULL DEFAULT 'received', -- received|sending|sent|failed|internal
    error                 text,
    provider              character varying(24),
    provider_message_id   character varying(255),
    ai_drafted            boolean NOT NULL DEFAULT false,
    attachments           jsonb NOT NULL DEFAULT '[]'::jsonb,       -- [{name, mime, size}] of what the owner sent
    created_at            timestamp with time zone NOT NULL DEFAULT now()
);

-- Canned replies the team inserts into the composer.
CREATE TABLE IF NOT EXISTS public.owner_support_canned_replies (
    id                    uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    title                 character varying(120) NOT NULL,
    body                  text NOT NULL,
    created_by_controller_user_id uuid,                             -- controller_users.id
    created_at            timestamp with time zone NOT NULL DEFAULT now(),
    updated_at            timestamp with time zone NOT NULL DEFAULT now()
);
