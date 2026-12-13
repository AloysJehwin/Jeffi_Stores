-- admin-service: tables. Load order comes from scripts/db-files.mjs.
-- Team hub (/admin/team-hub): staff chat, meetings and each member's Google connection. Members are admins.

--
-- Name: team_channels; Type: TABLE; Schema: public; Owner: -
-- kind dm | group. A DM's dm_key is its two admin ids, sorted and joined by ':', so a pair has one DM.
--

CREATE TABLE public.team_channels (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    kind character varying(8) NOT NULL,
    name character varying(120),
    topic text,
    dm_key character varying(80),
    created_by uuid,
    archived_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    last_message_at timestamp with time zone
);


--
-- Name: team_channel_members; Type: TABLE; Schema: public; Owner: -
-- Only members read or post in a channel; owners manage a group. Unread = messages after last_read_at.
--

CREATE TABLE public.team_channel_members (
    channel_id uuid NOT NULL,
    admin_id uuid NOT NULL,
    role character varying(8) DEFAULT 'member'::character varying NOT NULL,
    last_read_message_id uuid,
    last_read_at timestamp with time zone DEFAULT now() NOT NULL,
    muted boolean DEFAULT false NOT NULL,
    joined_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: team_messages; Type: TABLE; Schema: public; Owner: -
-- reactions: {"<emoji>": ["<admin id>", ...]}. thread_root_id points at the message a reply hangs under.
-- records: [{kind, id}] references to shared records, never their data. forwarded_from: the message this one copies.
--

CREATE TABLE public.team_messages (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    channel_id uuid NOT NULL,
    author_id uuid,
    body text DEFAULT ''::text NOT NULL,
    thread_root_id uuid,
    mentions uuid[] DEFAULT '{}'::uuid[] NOT NULL,
    attachments jsonb DEFAULT '[]'::jsonb NOT NULL,
    reactions jsonb DEFAULT '{}'::jsonb NOT NULL,
    edited_at timestamp with time zone,
    deleted_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    records jsonb DEFAULT '[]'::jsonb NOT NULL,
    forwarded_from uuid,
    pinned_at timestamp with time zone,
    pinned_by uuid
);


--
-- Name: team_tasks; Type: TABLE; Schema: public; Owner: -
-- A task one member hands another from a channel, optionally tied to a message and a shared record (kind + id, no data).
--

CREATE TABLE public.team_tasks (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    channel_id uuid NOT NULL,
    message_id uuid,
    title character varying(200) NOT NULL,
    notes text,
    assignee_id uuid NOT NULL,
    created_by uuid,
    due_at timestamp with time zone,
    status character varying(8) DEFAULT 'open'::character varying NOT NULL,
    record_kind character varying(24),
    record_id uuid,
    completed_at timestamp with time zone,
    completed_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: team_meetings; Type: TABLE; Schema: public; Owner: -
-- A meeting with a Google Calendar event and Meet link when its organiser had Google connected, else local only.
--

CREATE TABLE public.team_meetings (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    channel_id uuid,
    title character varying(200) NOT NULL,
    description text,
    starts_at timestamp with time zone NOT NULL,
    ends_at timestamp with time zone NOT NULL,
    timezone character varying(64) DEFAULT 'Asia/Kolkata'::character varying NOT NULL,
    created_by uuid,
    google_event_id character varying(255),
    google_calendar_id character varying(255),
    meet_url text,
    html_link text,
    status character varying(12) DEFAULT 'scheduled'::character varying NOT NULL,
    reminder_sent_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: team_meeting_attendees; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.team_meeting_attendees (
    meeting_id uuid NOT NULL,
    admin_id uuid,
    email character varying(255) NOT NULL,
    response character varying(12) DEFAULT 'needsAction'::character varying NOT NULL
);


--
-- Name: team_google_accounts; Type: TABLE; Schema: public; Owner: -
-- One Google connection per member. refresh_token_enc is encrypted with lib/crypto/token-cipher.
--

CREATE TABLE public.team_google_accounts (
    admin_id uuid NOT NULL,
    google_email character varying(255) NOT NULL,
    refresh_token_enc text NOT NULL,
    scopes text[] DEFAULT '{}'::text[] NOT NULL,
    connected_at timestamp with time zone DEFAULT now() NOT NULL,
    last_error text
);
