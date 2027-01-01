-- admin-service: tables. Load order comes from infra/scripts/db-files.mjs.

--
-- Shared tables for the sales-channel consoles (lib/channels): Google Merchant, Amazon Seller,
-- Amazon Ads, Meta Ads and social. Google Ads keeps its own ads_* tables.
-- channel: gmc, amazon, amazon_ads, meta_ads, social.
--

--
-- Name: channel_sync_log; Type: TABLE; Schema: public; Owner: -
-- One row per job run (kind: e.g. status, reports, pricing, orders), with row counts and errors.
--

CREATE TABLE public.channel_sync_log (
    id bigint NOT NULL,
    channel character varying(16) NOT NULL,
    kind character varying(32) NOT NULL,
    status character varying(16) NOT NULL,
    counts jsonb DEFAULT '{}'::jsonb NOT NULL,
    errors jsonb DEFAULT '[]'::jsonb NOT NULL,
    started_at timestamp with time zone DEFAULT now() NOT NULL,
    finished_at timestamp with time zone
);

CREATE SEQUENCE public.channel_sync_log_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

ALTER SEQUENCE public.channel_sync_log_id_seq OWNED BY public.channel_sync_log.id;
ALTER TABLE ONLY public.channel_sync_log ALTER COLUMN id SET DEFAULT nextval('public.channel_sync_log_id_seq'::regclass);


--
-- Name: channel_alerts; Type: TABLE; Schema: public; Owner: -
-- One open alert per (channel, dedupe_key) until the condition clears (lib/channels/alerts-engine.ts).
--

CREATE TABLE public.channel_alerts (
    id bigint NOT NULL,
    channel character varying(16) NOT NULL,
    rule character varying(40) NOT NULL,
    dedupe_key text NOT NULL,
    severity character varying(12) NOT NULL,
    title text NOT NULL,
    message text,
    entity_type character varying(32),
    entity_id text,
    data jsonb DEFAULT '{}'::jsonb NOT NULL,
    status character varying(16) DEFAULT 'open'::character varying NOT NULL,
    first_seen_at timestamp with time zone DEFAULT now() NOT NULL,
    last_seen_at timestamp with time zone DEFAULT now() NOT NULL,
    notified_at timestamp with time zone,
    resolved_at timestamp with time zone,
    dismissed_at timestamp with time zone,
    dismissed_by text
);

CREATE SEQUENCE public.channel_alerts_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

ALTER SEQUENCE public.channel_alerts_id_seq OWNED BY public.channel_alerts.id;
ALTER TABLE ONLY public.channel_alerts ALTER COLUMN id SET DEFAULT nextval('public.channel_alerts_id_seq'::regclass);


--
-- Name: channel_change_log; Type: TABLE; Schema: public; Owner: -
-- Changes made from a channel console: one row per attempt. status: applied, rejected (failed
-- validation, nothing sent) or failed (the channel refused the change).
--

CREATE TABLE public.channel_change_log (
    id bigint NOT NULL,
    channel character varying(16) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    admin_id uuid,
    admin_email text,
    action character varying(48) NOT NULL,
    entity_type character varying(32) NOT NULL,
    entity_id text,
    summary text NOT NULL,
    before jsonb,
    after jsonb,
    status character varying(16) NOT NULL,
    error text
);

CREATE SEQUENCE public.channel_change_log_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

ALTER SEQUENCE public.channel_change_log_id_seq OWNED BY public.channel_change_log.id;
ALTER TABLE ONLY public.channel_change_log ALTER COLUMN id SET DEFAULT nextval('public.channel_change_log_id_seq'::regclass);

--
-- Name: channel_brand_approvals; Type: TABLE; Schema: public; Owner: -
-- Whether a brand may be pushed to a sales channel (Amazon brand gating, a marketplace's brand
-- authorisation, or a brand the store keeps off Google). Pushes skip brands that aren't allowed.
--

CREATE TABLE public.channel_brand_approvals (
    channel character varying(16) NOT NULL,
    brand_id uuid NOT NULL,
    status character varying(16) NOT NULL,
    source character varying(24) DEFAULT 'manual'::character varying NOT NULL,
    note text,
    approval_url text,
    checked_at timestamp with time zone,
    updated_by text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    -- The channel exempted this brand from GTINs (Amazon grants it per brand and category).
    gtin_exempt boolean DEFAULT false NOT NULL
);


--
-- Name: channel_conversion_rules; Type: TABLE; Schema: public; Owner: -
-- How products convert to a sales channel: the channel default, a category's rule (nearest ancestor wins) or a
-- product's own. NULL mode inherits. infra/docs/plans/CHANNEL_PRODUCT_STANDARD.md section 4.
--

CREATE TABLE public.channel_conversion_rules (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    channel character varying(16) NOT NULL,
    scope character varying(10) NOT NULL,
    category_id uuid,
    product_id uuid,
    mode character varying(16),
    channel_category text,
    settings jsonb DEFAULT '{}'::jsonb NOT NULL,
    updated_by text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: channel_enquiries; Type: TABLE; Schema: public; Owner: -
-- Enquiries (leads) from IndiaMART, TradeIndia and JustDial: one row per enquiry of the source, whether it came by push
-- or by pull. The buyer_*, product, category and quantity columns are as the source gave them; user_id, product_id and
-- variant_id are what they match here. quiet: older than the connection, so nobody is told.
--

CREATE TABLE public.channel_enquiries (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    source character varying(16) NOT NULL,
    external_id character varying(120) NOT NULL,
    via character varying(8) NOT NULL,
    kind character varying(16) DEFAULT 'message'::character varying NOT NULL,
    received_at timestamp with time zone NOT NULL,
    quiet boolean DEFAULT false NOT NULL,
    buyer_name text,
    buyer_company text,
    buyer_phone text,
    buyer_phone_alt text,
    -- The last ten digits of buyer_phone.
    phone_key character varying(10),
    buyer_email text,
    buyer_email_alt text,
    buyer_address text,
    buyer_city text,
    buyer_state text,
    buyer_pincode text,
    buyer_country text,
    do_not_call boolean DEFAULT false NOT NULL,
    product_name text,
    category_name text,
    quantity text,
    subject text,
    message text,
    call_seconds integer,
    product_id uuid,
    variant_id uuid,
    user_id uuid,
    status character varying(12) DEFAULT 'new'::character varying NOT NULL,
    status_at timestamp with time zone DEFAULT now() NOT NULL,
    assigned_to uuid,
    quotation_id uuid,
    replied_at timestamp with time zone,
    note text,
    raw jsonb DEFAULT '{}'::jsonb NOT NULL,
    -- Set once it is matched and the staff are told; the job finishes a row a stopped process left behind.
    processed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: channel_enquiry_sources; Type: TABLE; Schema: public; Owner: -
-- How far each source is read. fetched_until moves only after a window came in whole; back_from to back_to is what is
-- still to be read of the time before (newest first, not before back_after). The keys are in the integration credentials.
--

CREATE TABLE public.channel_enquiry_sources (
    source character varying(16) NOT NULL,
    connected_at timestamp with time zone DEFAULT now() NOT NULL,
    fetched_until timestamp with time zone,
    back_from timestamp with time zone,
    back_to timestamp with time zone,
    back_after timestamp with time zone,
    last_call_at timestamp with time zone,
    pause_until timestamp with time zone,
    last_ok_at timestamp with time zone,
    last_push_at timestamp with time zone,
    -- A code of lib/enquiries (the panel has the words) and what the source itself said.
    last_error character varying(24),
    last_error_text text,
    last_error_at timestamp with time zone,
    -- What a source needs remembered between calls (which of IndiaMART's two time formats its key takes).
    memo jsonb DEFAULT '{}'::jsonb NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: channel_enquiries_deleted; Type: TABLE; Schema: public; Owner: -
-- Enquiries the staff deleted. The next reading of the source brings them again; one that stands here is not stored.
--

CREATE TABLE public.channel_enquiries_deleted (
    source character varying(16) NOT NULL,
    external_id character varying(120) NOT NULL,
    deleted_at timestamp with time zone DEFAULT now() NOT NULL
);


-- Where each marketplace field takes its value, per channel category (Amazon product type, marketplace template
-- category) and optionally one of our categories. Platform defaults live in code; rows here are the store's own.
CREATE TABLE public.channel_field_maps (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    channel character varying(16) NOT NULL,
    channel_category text NOT NULL,
    category_id uuid,
    field text NOT NULL,
    sources text[] DEFAULT '{}'::text[] NOT NULL,
    fixed_value text,
    translations jsonb DEFAULT '{}'::jsonb NOT NULL,
    updated_by text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: channel_products; Type: TABLE; Schema: public; Owner: -
-- Which products a sales channel lists: one row per choice of the staff. The row of a sub-option beats the row of its
-- option, which beats the row of the product; without one the channel's rule for new products decides (site_settings).
-- channel is checked by its form only: the list of channels is in lib/channels/product-channels.ts.
--

CREATE TABLE public.channel_products (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    channel character varying(16) NOT NULL,
    product_id uuid NOT NULL,
    variant_id uuid,
    sub_variant_id uuid,
    listed boolean NOT NULL,
    updated_by text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: channel_stock; Type: TABLE; Schema: public; Owner: -
-- A sales channel's own stock number of a product, option or sub-option, used while stock validation is off
-- (lib/marketplace/own-stock.ts). What is left is quantity less the channel's orders placed after set_at.
-- typed: a person entered it; false for the number a listing started with.
--

CREATE TABLE public.channel_stock (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    channel character varying(16) NOT NULL,
    product_id uuid NOT NULL,
    variant_id uuid,
    sub_variant_id uuid,
    quantity integer NOT NULL,
    typed boolean DEFAULT false NOT NULL,
    set_at timestamp with time zone DEFAULT now() NOT NULL,
    set_by text
);
