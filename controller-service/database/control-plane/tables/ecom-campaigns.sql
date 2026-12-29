--
-- Ecom's own marketing campaigns (controller Marketing -> Campaigns), apart from any store's campaigns.
-- ecom_campaign_datasets: contact lists from an upload, a linked Google Sheet, rows typed by hand, or platform data
--   (store owners, sign-up leads, support enquiries, outreach lists). mapping = contact field -> source column.
-- ecom_campaign_contacts: one row per contact, deduplicated per dataset by row_key; raw keeps the source row so a new
--   mapping applies without a re-upload. manual = edited by hand, which a sync then leaves alone.
-- ecom_marketing_suppressions: the global unsubscribe list every send honours (email address or E.164 phone).
-- ecom_campaign_segments: filters over one, several or every dataset.
-- ecom_campaigns: broadcasts, drips, follow-ups and re-engagement; steps run in order, each after a delay.
-- ecom_campaign_recipients: one row per contact, step and channel (status and why), plus test sends.
--
CREATE TABLE IF NOT EXISTS public.ecom_campaign_datasets (
    id               uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    name             character varying(160) NOT NULL,
    source           character varying(20) NOT NULL,              -- upload | google_sheet | manual | platform
    source_ref       jsonb NOT NULL DEFAULT '{}'::jsonb,           -- sheet: spreadsheetId, sheetTitle; platform: kind, listId; upload: fileName
    mapping          jsonb NOT NULL DEFAULT '{}'::jsonb,
    columns          text[] NOT NULL DEFAULT '{}'::text[],
    default_consent  character varying(16) NOT NULL DEFAULT 'unknown',
    auto_sync        boolean NOT NULL DEFAULT true,
    row_count        integer NOT NULL DEFAULT 0,
    last_synced_at   timestamp with time zone,
    last_sync        jsonb,                                         -- total, inserted, updated, removed, invalid, duplicates, error
    sync_lock_until  timestamp with time zone,
    created_by       uuid,
    created_at       timestamp with time zone NOT NULL DEFAULT now(),
    updated_at       timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ecom_campaign_contacts (
    id           uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    dataset_id   uuid NOT NULL,
    row_key      character varying(400) NOT NULL,
    name         character varying(200),
    email        character varying(320),
    phone        character varying(32),
    company      character varying(200),
    city         character varying(120),
    tags         text[] NOT NULL DEFAULT '{}'::text[],
    fields       jsonb NOT NULL DEFAULT '{}'::jsonb,
    raw          jsonb NOT NULL DEFAULT '{}'::jsonb,
    email_valid  boolean NOT NULL DEFAULT false,
    phone_valid  boolean NOT NULL DEFAULT false,
    consent      character varying(16) NOT NULL DEFAULT 'unknown', -- opted_in | unknown | opted_out
    source_row   integer,
    manual       boolean NOT NULL DEFAULT false,
    created_at   timestamp with time zone NOT NULL DEFAULT now(),
    updated_at   timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ecom_marketing_suppressions (
    id          uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    channel     character varying(10) NOT NULL,                    -- email | phone
    value       character varying(320) NOT NULL,
    reason      character varying(20) NOT NULL,                    -- unsubscribed | bounced | complaint | manual
    source      character varying(80),
    created_by  uuid,
    created_at  timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ecom_campaign_segments (
    id           uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    name         character varying(160) NOT NULL,
    description  text,
    dataset_ids  uuid[] NOT NULL DEFAULT '{}'::uuid[],               -- empty = every dataset
    rules        jsonb NOT NULL DEFAULT '{"match":"all","conditions":[]}'::jsonb,
    created_by   uuid,
    created_at   timestamp with time zone NOT NULL DEFAULT now(),
    updated_at   timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ecom_campaigns (
    id               uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    name             character varying(160) NOT NULL,
    kind             character varying(20) NOT NULL DEFAULT 'broadcast', -- broadcast | drip | follow_up | reengagement
    status           character varying(16) NOT NULL DEFAULT 'draft',     -- draft | scheduled | running | paused | completed | cancelled
    segment_id       uuid,
    scenario         character varying(40),                                -- the automatic campaign it is (lib/ecom-campaigns/scenarios); null = made by hand
    steps            jsonb NOT NULL DEFAULT '[]'::jsonb,
    start_at         timestamp with time zone,
    started_at       timestamp with time zone,
    completed_at     timestamp with time zone,
    quiet_start      smallint NOT NULL DEFAULT 21,                         -- hours, India time; equal start and end = no quiet hours
    quiet_end        smallint NOT NULL DEFAULT 9,
    rate_per_minute  integer NOT NULL DEFAULT 60,
    daily_limit      integer,                                              -- messages per India day; null = no limit
    require_consent  boolean NOT NULL DEFAULT false,
    lock_until       timestamp with time zone,
    last_run_at      timestamp with time zone,
    last_error       text,
    created_by       uuid,
    created_at       timestamp with time zone NOT NULL DEFAULT now(),
    updated_at       timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ecom_campaign_recipients (
    id               uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    campaign_id      uuid NOT NULL,
    contact_id       uuid,
    step             smallint NOT NULL DEFAULT 0,
    channel          character varying(10) NOT NULL,                 -- email | whatsapp | sms
    destination      character varying(320) NOT NULL,
    name             character varying(200),
    status           character varying(16) NOT NULL,                 -- sending | sent | failed | skipped | suppressed
    reason           character varying(300),
    provider_ref     character varying(200),
    locale           character varying(10),                          -- the language a WhatsApp or SMS went out in
    token            character varying(40) NOT NULL,
    test             boolean NOT NULL DEFAULT false,
    sent_at          timestamp with time zone NOT NULL DEFAULT now(),
    delivered_at     timestamp with time zone,                      -- WhatsApp and SMS
    opened_at        timestamp with time zone,                      -- an email opened, a WhatsApp read
    clicked_at       timestamp with time zone,
    unsubscribed_at  timestamp with time zone,
    bounced_at       timestamp with time zone,                      -- the address does not exist or refused the mail for good
    complained_at    timestamp with time zone                       -- the reader marked it as spam
);
