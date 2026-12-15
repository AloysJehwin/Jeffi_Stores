-- Ecom's own Google Ads account (controller Marketing > Google Ads).
--
-- ecom_ads_change_log: every write the controller sends to that account, with who sent it and what Google said.
-- 'validated' rows were sent with validateOnly (development or a non-test account without live writes) and changed
-- nothing. The store admins log their writes in each store's ads_change_log instead.

CREATE TABLE IF NOT EXISTS public.ecom_ads_change_log (
    id                 uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    created_at         timestamp with time zone DEFAULT now() NOT NULL,
    controller_user_id uuid,
    actor_email        character varying(255),
    action             character varying(60) NOT NULL,
    entity_type        character varying(40) NOT NULL,
    entity_id          character varying(64),
    summary            text NOT NULL,
    request            jsonb,
    status             character varying(20) NOT NULL,        -- applied | failed | rejected | validated
    result             jsonb,
    error              text,
    google_request_id  character varying(100)
);

-- Ecom's own Meta Ads account (controller Marketing > Meta Ads) logs here, never in channel_change_log (that is a
-- store tenant's). 'validated' rows ran as a preview only (ECOM_META_ADS_WRITES is not 'live') and changed nothing.
CREATE TABLE IF NOT EXISTS public.ecom_meta_ads_change_log (
    id                 uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    created_at         timestamp with time zone DEFAULT now() NOT NULL,
    controller_user_id uuid,
    actor_email        character varying(255),
    action             character varying(60) NOT NULL,
    entity_type        character varying(40) NOT NULL,
    entity_id          character varying(64),
    summary            text NOT NULL,
    request            jsonb,
    status             character varying(20) NOT NULL,        -- applied | failed | rejected | validated
    result             jsonb,
    error              text,
    fbtrace_id         character varying(100)
);
