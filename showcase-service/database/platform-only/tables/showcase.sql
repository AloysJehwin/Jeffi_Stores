-- showcase-service: platform-only tables (flagship DB only, never a store tenant's). Load order comes from infra/scripts/db-files.mjs.

--
-- showcase_sites: a Showcase, the one-page site of a business served at site-{slug}.<root> by showcase-service
-- (infra/shared/store-core/src/lib/showcase). Read and written through the control-plane pool: a Showcase-only workspace
-- has no store database. Hosting is free for SHOWCASE_TRIAL_DAYS from the first publish, then a showcase_site line on the
-- workspace's subscription (controller-service/src/lib/billing); billing writes paid_until.
--
CREATE TABLE IF NOT EXISTS public.showcase_sites (
    id                       uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    tenant_id                uuid,                                    -- the workspace whose wallet pays (no FK: control-plane set loads later)
    owner_id                 uuid NOT NULL,
    slug                     character varying(58) NOT NULL,          -- site-{slug}.<root>; 58 keeps the label within 63
    status                   character varying(16) NOT NULL DEFAULT 'draft', -- draft|live|paused
    business                 jsonb NOT NULL DEFAULT '{}'::jsonb,      -- ShowcaseBusiness
    content                  jsonb NOT NULL DEFAULT '{}'::jsonb,      -- ShowcaseContent
    page                     jsonb,                                   -- PageDoc (key showcase:home), null until made
    theme                    jsonb,                                   -- ThemeTokens
    paid_until               timestamp with time zone,                -- hosting paid up to here
    renew                    boolean NOT NULL DEFAULT true,
    pause_reason             character varying(16),                   -- owner|unpaid while paused
    renewal_reminded_for     timestamp with time zone,                -- the paid_until the 3-day reminder went out for
    charge_failed_at         timestamp with time zone,                -- first failed renewal of the current period
    last_charge_error        text,
    free_generation_used_at  timestamp with time zone,
    generations              integer NOT NULL DEFAULT 0,
    custom_domain            character varying(253),
    published_at             timestamp with time zone,                -- the first publish (starts the trial)
    trial_ends_at            timestamp with time zone,                -- set at the first publish; the billing sweep pauses an unpaid site then
    created_at               timestamp with time zone NOT NULL DEFAULT now(),
    updated_at               timestamp with time zone NOT NULL DEFAULT now()
);

-- showcase_leads: enquiries from a Showcase's contact form (POST /api/leads on the site's host).
CREATE TABLE IF NOT EXISTS public.showcase_leads (
    id          uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    site_id     uuid NOT NULL,
    name        character varying(120) NOT NULL,
    phone       character varying(32),
    email       character varying(254),
    message     text,
    created_at  timestamp with time zone NOT NULL DEFAULT now(),
    read_at     timestamp with time zone,
    session_id  character varying(64)                -- the showcase_sessions visit it came from, when one matched
);

-- showcase_site_revisions: a new version of a claimed Showcase, built beside it from a redesign asked for on an outreach
-- call or chat (controller-service/src/lib/outreach/build/revision.ts); its owner publishes or discards it from the
-- dashboard (controller-service/src/lib/showcase-builder/revisions.ts). One open (building, ready, failed) per site.
CREATE TABLE IF NOT EXISTS public.showcase_site_revisions (
    id           uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    site_id      uuid NOT NULL,
    contact_id   uuid,                                    -- outreach_contacts.id of who asked (no FK: the control-plane set loads after this one)
    status       character varying(16) NOT NULL DEFAULT 'building', -- building|ready|failed|published|discarded
    source       character varying(16),                   -- call|chat: where it was asked for
    brief_hash   character varying(16),                   -- the outreach brief it was built from (build/brief.ts briefHash)
    request      jsonb NOT NULL DEFAULT '{}'::jsonb,      -- what was asked: whatTheyDo, audience, style, highlights, language
    page         jsonb,                                   -- PageDoc (key showcase:home), set when ready
    theme        jsonb,                                   -- ThemeTokens
    business     jsonb,                                   -- the ShowcaseBusiness fields it changes
    content      jsonb,                                   -- the ShowcaseContent lists it replaces
    studio       jsonb,                                   -- answers, brief, plan, direction: the owner's studio takes them on publish
    error        text,
    spent_inr    numeric(12,4) NOT NULL DEFAULT 0,         -- platform-funded AI spend
    created_at   timestamp with time zone NOT NULL DEFAULT now(),
    updated_at   timestamp with time zone NOT NULL DEFAULT now(),
    ready_at     timestamp with time zone,
    decided_at   timestamp with time zone,                -- published or discarded (or replaced by a newer request)
    decided_by   uuid,                                    -- the owner who decided; null when a newer request replaced it
    -- A custom design (kind custom) is made from its owner's wishes for a price (controller-service/src/lib/showcase-custom).
    kind         character varying(16) NOT NULL DEFAULT 'redesign', -- redesign (asked on a call or chat) | custom
    stage        character varying(16),                   -- custom: wishes|openings|choose|building|checking|ready|changing|taken|failed|dropped
    owner_id     uuid,                                    -- custom: who ordered it
    tenant_id    uuid,                                    -- custom: whose wallet pays
    wishes       jsonb,                                   -- custom: what the owner asked for
    custom       jsonb,                                   -- custom: plan, the two openings, the choice, look check, changes round
    prior        jsonb,                                   -- custom: the site's page and look before it was taken over
    charge_ref   character varying(64),                   -- custom: wallet ref of the payment's hold (one per try)
    charged_amount   numeric(12,2) NOT NULL DEFAULT 0,    -- custom: what the owner paid, in charged_currency
    charged_currency character(3),                        -- custom: ISO 4217 code of the payment; a refund gives back the same
    refunded_at  timestamp with time zone,                -- custom: paid back, once, when it could not be made
    attempts     smallint NOT NULL DEFAULT 0,             -- custom: tries of the running stage
    worker_id    uuid,                                    -- custom: the process running the stage
    worker_at    timestamp with time zone                 -- custom: when that process last said it was alive
);
