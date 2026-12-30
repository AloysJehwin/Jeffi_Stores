-- admin-service: tables. Load order comes from infra/scripts/db-files.mjs.

--
-- Name: document_addons; Type: TABLE; Schema: public; Owner: -
--
-- Standalone charges (packing, delivery, an installation visit) a quotation, invoice or cash sale takes as a line.
--

CREATE TABLE public.document_addons (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name character varying(120) NOT NULL,
    description text,
    sac_code character varying(8),
    gst_rate numeric(5,2) DEFAULT 18 NOT NULL,
    tax_mode character varying(10) DEFAULT 'items'::character varying NOT NULL,
    price numeric(12,2) DEFAULT 0 NOT NULL,
    price_includes_gst boolean DEFAULT true NOT NULL,
    unit character varying(10) DEFAULT 'NOS'::character varying NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);
