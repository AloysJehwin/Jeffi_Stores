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
