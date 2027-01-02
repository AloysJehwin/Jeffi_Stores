-- controller-service: the controller's Team hub (/team-hub on controller.<root>): staff chat, meetings and each member's
-- Google connection. Same shape as the store admin's team_* tables, but members are controller_users. Platform-only.
-- A column named admin_id holds a controller_users id, so the shared team-hub code reads both with one set of queries.

-- kind dm | group. A DM's dm_key is its two member ids, sorted and joined by ':', so a pair has one DM.
CREATE TABLE IF NOT EXISTS public.ctl_team_channels (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    kind character varying(8) NOT NULL,
    name character varying(120),
    topic text,
    dm_key character varying(80),
    created_by uuid,
    archived_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    last_message_at timestamp with time zone
);

-- Only members read or post in a channel; owners manage a group. Unread = messages after last_read_at.
CREATE TABLE IF NOT EXISTS public.ctl_team_channel_members (
    channel_id uuid NOT NULL,
    admin_id uuid NOT NULL,
    role character varying(8) DEFAULT 'member'::character varying NOT NULL,
    last_read_message_id uuid,
    last_read_at timestamp with time zone DEFAULT now() NOT NULL,
    muted boolean DEFAULT false NOT NULL,
    joined_at timestamp with time zone DEFAULT now() NOT NULL
);

-- reactions: {"<emoji>": ["<member id>", ...]}. thread_root_id points at the message a reply hangs under.
CREATE TABLE IF NOT EXISTS public.ctl_team_messages (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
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

-- A meeting with a Google Calendar event and Meet link when its organiser had Google connected, else local only.
CREATE TABLE IF NOT EXISTS public.ctl_team_meetings (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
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

CREATE TABLE IF NOT EXISTS public.ctl_team_meeting_attendees (
    meeting_id uuid NOT NULL,
    admin_id uuid,
    email character varying(255) NOT NULL,
    response character varying(12) DEFAULT 'needsAction'::character varying NOT NULL
);

-- One Google connection per member. refresh_token_enc is encrypted with lib/crypto/token-cipher.
CREATE TABLE IF NOT EXISTS public.ctl_team_google_accounts (
    admin_id uuid NOT NULL,
    google_email character varying(255) NOT NULL,
    refresh_token_enc text NOT NULL,
    scopes text[] DEFAULT '{}'::text[] NOT NULL,
    connected_at timestamp with time zone DEFAULT now() NOT NULL,
    last_error text
);

-- The team's own Slack workspace (Team & access -> Slack), one row. The bot token is encrypted (lib/crypto/token-cipher)
-- and never leaves the server; channel_id is where "Send to Slack" goes unless another is picked.
CREATE TABLE IF NOT EXISTS public.team_slack_connection (
    id smallint DEFAULT 1 NOT NULL,
    token_enc text NOT NULL,
    workspace_id text NOT NULL,
    workspace_name text,
    bot_name text,
    channel_id text,
    channel_name text,
    connected_by uuid,                                    -- controller_users
    connected_at timestamp with time zone DEFAULT now() NOT NULL
);
