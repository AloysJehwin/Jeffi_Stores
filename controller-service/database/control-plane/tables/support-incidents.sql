--
-- Incidents in Support (controller-service/src/lib/owner-support/incidents, infra/docs/CONTROLLER_SUPPORT.md): one problem
-- that many owners report. A report points at the conversation it came from; the timeline holds every change, the
-- team's notes and files, the fix notice and what owners add from the portal.
--
CREATE SEQUENCE IF NOT EXISTS public.support_incidents_number_seq;

CREATE TABLE IF NOT EXISTS public.support_incidents (
    id                    uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    number                integer DEFAULT nextval('public.support_incidents_number_seq'::regclass) NOT NULL, -- #12 to the team and reporters
    title                 character varying(200) NOT NULL,          -- reporters see it in the portal
    area                  character varying(16) NOT NULL DEFAULT 'other', -- storefront|checkout|payments|orders|admin|messages|domains|billing|other
    detail                character varying(500),                   -- what exactly is affected
    severity              character varying(16) NOT NULL DEFAULT 'minor', -- critical|major|minor
    status                character varying(16) NOT NULL DEFAULT 'new', -- new|investigating|fixing|fixed|closed
    owner_controller_user_id uuid,                                  -- controller_users.id of who works on it
    created_by_controller_user_id uuid,
    first_reported_at     timestamp with time zone NOT NULL DEFAULT now(), -- the earliest report: answer and fix times count from here
    answered_at           timestamp with time zone,                 -- first taken up: left new, or got someone
    fixed_at              timestamp with time zone,
    closed_at             timestamp with time zone,
    notified_at           timestamp with time zone,                 -- reporters were last told it is fixed
    created_at            timestamp with time zone NOT NULL DEFAULT now(),
    updated_at            timestamp with time zone NOT NULL DEFAULT now()
);

-- One row per conversation that reported it: an owner conversation or a Team WhatsApp chat (no FK, two tables).
CREATE TABLE IF NOT EXISTS public.support_incident_reports (
    id                    uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    incident_id           uuid NOT NULL,
    source                character varying(8) NOT NULL,            -- owner: owner_support_conversations; team: team_wa_conversations
    conversation_id       uuid NOT NULL,
    owner_id              uuid,
    tenant_id             uuid,
    channel               character varying(16) NOT NULL,           -- whatsapp|email|chat: where they reported it; the fix notice goes there
    excerpt               text,                                     -- what they wrote
    media                 jsonb DEFAULT '[]'::jsonb NOT NULL,       -- what they sent with it: [{kind, mime, name, size, source, conversationId, messageId}], never the file itself
    reported_at           timestamp with time zone NOT NULL DEFAULT now(),
    added_by_controller_user_id uuid,
    notify_state          character varying(16),                    -- sending|sent|failed|refused, once a notice was tried
    notify_error          text,
    notified_at           timestamp with time zone,
    created_at            timestamp with time zone NOT NULL DEFAULT now()
);

-- The timeline: changes, notes and files (internal), the fix notice, and owners' additions from the portal.
CREATE TABLE IF NOT EXISTS public.support_incident_events (
    id                    uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    incident_id           uuid NOT NULL,
    kind                  character varying(16) NOT NULL,           -- opened|status|severity|owner|edit|note|report|unreport|file|notify|owner_note
    body                  text,
    from_value            character varying(64),
    to_value              character varying(64),
    file                  jsonb,                                    -- kind file (the team's) or owner_note (an owner's): {name, mime, size, key}
    actor_controller_user_id uuid,
    actor_name            character varying(200),
    owner_id              uuid,                                     -- kind owner_note: the owner who added it
    created_at            timestamp with time zone NOT NULL DEFAULT now()
);
