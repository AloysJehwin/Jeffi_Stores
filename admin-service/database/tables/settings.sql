-- admin-service: tables. Load order comes from infra/scripts/db-files.mjs.

-- Generated from live RDS jeffi_stores on 2026-06-30
-- Schema-only dump, no owner, no acl


--
-- Name: shipping_zones; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.shipping_zones (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    name character varying(100) NOT NULL,
    states jsonb,
    base_rate numeric(10,2) NOT NULL,
    per_kg_rate numeric(10,2) DEFAULT 0,
    free_shipping_threshold numeric(12,2),
    is_active boolean DEFAULT true,
    created_at timestamp with time zone DEFAULT now(),
    -- Rates for stores outside India (lib/shipping/zones.ts); India keeps its carrier quotes. '*' = every other country.
    countries text[] DEFAULT '{}'::text[] NOT NULL,
    -- Postcode prefixes ('SW1A', 'BT*') or ranges of same-length numbers ('10000...14999'); none = the whole country.
    postcodes text[] DEFAULT '{}'::text[] NOT NULL,
    -- The first active zone by sort_order that takes a destination prices it.
    sort_order integer DEFAULT 0 NOT NULL,
    -- [{"upToKg": 1, "price": 4.9}, ...]; empty = base_rate is a flat price.
    weight_bands jsonb DEFAULT '[]'::jsonb NOT NULL,
    transit_days_min integer,
    transit_days_max integer
);


--
-- Name: site_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.site_settings (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    key character varying(100) NOT NULL,
    value text,
    data_type character varying(50) DEFAULT 'string'::character varying,
    description text,
    updated_at timestamp with time zone DEFAULT now(),
    updated_by uuid
);


--
-- Name: site_control_drafts; Type: TABLE; Schema: public; Owner: -
-- Per-admin draft for site-controls editor. One row per (admin, scope).
-- Publish writes to site_settings; Cancel discards.

CREATE TABLE public.site_control_drafts (
    admin_id uuid NOT NULL,
    scope character varying(32) NOT NULL,
    fields jsonb DEFAULT '{}'::jsonb NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: suppliers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.suppliers (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    name character varying(255) NOT NULL,
    gstin character varying(20),
    contact_name character varying(255),
    phone character varying(20),
    email character varying(255),
    address text,
    payment_terms integer DEFAULT 30,
    notes text,
    is_active boolean DEFAULT true,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    bank_name text,
    account_number text,
    ifsc text,
    upi_id text
);
