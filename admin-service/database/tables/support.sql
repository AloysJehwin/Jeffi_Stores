-- admin-service: tables. Load order comes from infra/scripts/db-files.mjs.

-- Generated from live RDS jeffi_stores on 2026-06-30
-- Schema-only dump, no owner, no acl


--
-- Name: support_messages; Type: TABLE; Schema: public; Owner: -
-- sender: customer | admin | ai | bot | system ('user' is the pre-2026-10 web-chat spelling of customer).
-- origin (WhatsApp inbox): phone = sent from the WhatsApp Business app (coexistence echo), history = imported
-- chat history, auto = the inbox AI's auto-reply; null = written here.
-- reply_to_id: the message this one quotes (WhatsApp reply). reactions: { customer?: emoji, business?: emoji }.
-- edited_at / original_text: the customer edited it on WhatsApp (message holds the new wording, original_text the
-- first). deleted_at: they deleted it for everyone (message emptied).
--

CREATE TABLE public.support_messages (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    session_id uuid,
    sender character varying(10) NOT NULL,
    message text NOT NULL,
    created_at timestamp with time zone DEFAULT now(),
    admin_id uuid,
    channel character varying(16) DEFAULT 'web'::character varying NOT NULL,
    client_id character varying(128),
    payload jsonb,
    lang character varying(10),
    translations jsonb DEFAULT '{}'::jsonb NOT NULL,
    status character varying(12) DEFAULT 'sent'::character varying NOT NULL,
    delivered_at timestamp with time zone,
    read_at timestamp with time zone,
    provider character varying(16),
    provider_sid character varying(128),
    error text,
    reply_context_id uuid,
    entity_type character varying(32),
    entity_id uuid,
    email_message_id character varying(255),
    origin character varying(12),
    reply_to_id uuid,
    reactions jsonb DEFAULT '{}'::jsonb NOT NULL,
    edited_at timestamp with time zone,
    original_text text,
    deleted_at timestamp with time zone
);


--
-- Name: support_sessions; Type: TABLE; Schema: public; Owner: -
-- wa_provider: the WhatsApp provider the chat came in on (twilio | aws | meta); meta = the store's own number
-- linked on the WhatsApp page (/admin/whatsapp), where staff answer and the AI suggests (lib/support/wa-ai).
-- pinned_at / archived_at / labels / ai_enabled: that page's chat list and the per-chat AI switch.
-- ai_timer_minutes / ai_timer_until: staff let the AI answer when nobody replies within N minutes (until a time, or
-- until cancelled); ai_reply_due_at: the pending AI answer to the latest customer message (a human reply clears it).
-- remind_at / remind_note / remind_admin_id / reminded_at: a staff reminder on the chat (bell notification when due).
-- marked_unread_at: staff marked the chat unread (cleared when opened). wa_away_sent_at: the away message last went out.
--

CREATE TABLE public.support_sessions (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    user_id uuid,
    tenant_id uuid,
    status character varying(20) DEFAULT 'open'::character varying,
    admin_name character varying(100),
    created_at timestamp with time zone DEFAULT now(),
    closed_at timestamp with time zone,
    ticket_number character varying(24),
    channel character varying(16) DEFAULT 'web'::character varying NOT NULL,
    handler character varying(10) DEFAULT 'ai'::character varying NOT NULL,
    assigned_admin_id uuid,
    handoff_reason text,
    handoff_summary text,
    handoff_at timestamp with time zone,
    customer_lang character varying(10),
    contact_phone character varying(20),
    contact_name character varying(120),
    customer_last_seen_at timestamp with time zone,
    admin_last_seen_at timestamp with time zone,
    last_message_at timestamp with time zone,
    customer_notified_at timestamp with time zone,
    wa_window_expires_at timestamp with time zone,
    contact_email character varying(255),
    email_subject character varying(255),
    wa_audience character varying(10),
    wa_provider character varying(10),
    ai_summary text,
    ai_summary_at timestamp with time zone,
    pinned_at timestamp with time zone,
    archived_at timestamp with time zone,
    labels text[] DEFAULT '{}'::text[] NOT NULL,
    ai_enabled boolean DEFAULT true NOT NULL,
    ai_timer_minutes integer,
    ai_timer_until timestamp with time zone,
    ai_reply_due_at timestamp with time zone,
    remind_at timestamp with time zone,
    remind_note text,
    remind_admin_id uuid,
    reminded_at timestamp with time zone,
    marked_unread_at timestamp with time zone,
    wa_away_sent_at timestamp with time zone
);


--
-- Name: support_message_parts; Type: TABLE; Schema: public; Owner: -
-- One WhatsApp message per part of a reply: its text and each attachment go out as separate WhatsApp messages,
-- each with its own id and ticks. The reply's status is the least advanced part's (failed if any failed).
-- support_messages.provider_sid keeps the first part's id.
--

CREATE TABLE public.support_message_parts (
    provider_sid character varying(128) NOT NULL,
    message_id uuid NOT NULL,
    part smallint NOT NULL,
    status character varying(12) DEFAULT 'sent'::character varying NOT NULL,
    error text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: support_note_closes; Type: TABLE; Schema: public; Owner: -
-- The assistant's handover note in a chat, closed by one staff member: hidden on all their devices until the next
-- handover (a new support_sessions.handoff_at).
--

CREATE TABLE public.support_note_closes (
    admin_id uuid NOT NULL,
    session_id uuid NOT NULL,
    handoff_at timestamp with time zone NOT NULL,
    closed_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: support_ticket_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.support_ticket_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: support_message_attachments; Type: TABLE; Schema: public; Owner: -
-- A file on a support message; the bytes live in the Drive (drive_files).
--

CREATE TABLE public.support_message_attachments (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    message_id uuid NOT NULL,
    drive_file_id uuid,
    kind character varying(12) NOT NULL,
    mime_type character varying(120) NOT NULL,
    name character varying(255) NOT NULL,
    size_bytes bigint DEFAULT 0 NOT NULL,
    width integer,
    height integer,
    duration_seconds numeric(10,2),
    created_at timestamp with time zone DEFAULT now(),
    transcript text
);


--
-- Name: support_ai_actions; Type: TABLE; Schema: public; Owner: -
-- An action the support AI proposed (cancel, return, address change) and what became of it.
--

CREATE TABLE public.support_ai_actions (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    session_id uuid NOT NULL,
    message_id uuid,
    kind character varying(40) NOT NULL,
    args jsonb DEFAULT '{}'::jsonb NOT NULL,
    status character varying(12) DEFAULT 'pending'::character varying NOT NULL,
    result jsonb,
    created_at timestamp with time zone DEFAULT now(),
    decided_at timestamp with time zone,
    awaiting character varying(10) DEFAULT 'customer'::character varying NOT NULL,
    context_id uuid,
    entity_type character varying(32),
    entity_id uuid,
    confidence numeric(4,3),
    reading text,
    decided_by_admin_id uuid,
    auto_applied boolean DEFAULT false NOT NULL
);
