-- admin-service: tables. Load order comes from infra/scripts/db-files.mjs.
-- The store's WhatsApp business inbox (infra/docs/WHATSAPP_INBOX.md): internal notes, what the AI read from each
-- customer message, and names from the WhatsApp Business app's contacts. Chats and messages themselves are
-- support_sessions / support_messages (support.sql).

--
-- Name: support_notes; Type: TABLE; Schema: public; Owner: -
-- An internal note a staff member left on a chat; never sent to the customer.
--

CREATE TABLE public.support_notes (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    session_id uuid NOT NULL,
    admin_id uuid,
    admin_name character varying(100),
    body text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: support_ai_insights; Type: TABLE; Schema: public; Owner: -
-- What the inbox AI read from one customer message (lib/support/wa-ai): intent, the items asked for with their
-- catalog matches (prices from the catalog only), a payment screenshot's UTR and the open UPI intent it matches, a
-- voice note's or image's text, and the suggested reply. kind: message (one inbound message) | followup (an
-- unanswered quotation) | summary.
--

CREATE TABLE public.support_ai_insights (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    session_id uuid NOT NULL,
    message_id uuid,
    kind character varying(12) DEFAULT 'message'::character varying NOT NULL,
    intent character varying(24),
    confidence numeric(4,3),
    lang character varying(10),
    transcript text,
    image_text text,
    items jsonb DEFAULT '[]'::jsonb NOT NULL,
    payment jsonb,
    reply text,
    reply_products jsonb DEFAULT '[]'::jsonb NOT NULL,
    entity_type character varying(32),
    entity_id uuid,
    status character varying(12) DEFAULT 'pending'::character varying NOT NULL,
    error text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: wa_contacts; Type: TABLE; Schema: public; Owner: -
-- A WhatsApp contact's name: from the WhatsApp Business app's address book (coexistence contact sync) or the
-- profile name on their messages. phone is E.164 with the +. blocked_at / blocked_by: staff blocked the contact on
-- the store's number (Meta block_users).
--

CREATE TABLE public.wa_contacts (
    phone character varying(20) NOT NULL,
    name character varying(160),
    profile_name character varying(160),
    source character varying(16) DEFAULT 'webhook'::character varying NOT NULL,
    synced_at timestamp with time zone DEFAULT now() NOT NULL,
    blocked_at timestamp with time zone,
    blocked_by uuid
);


--
-- Name: wa_quick_replies; Type: TABLE; Schema: public; Owner: -
-- The team's saved replies on the WhatsApp page: typed as /shortcut in the composer.
--

CREATE TABLE public.wa_quick_replies (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    shortcut character varying(32) NOT NULL,
    body text NOT NULL,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);
