-- admin-service: tables. Load order comes from infra/scripts/db-files.mjs.

--
-- Name: tax_rates; Type: TABLE; Schema: public; Owner: -
-- The tax a store outside India charges (Settings > Taxes, lib/tax); Indian GST keeps its rate on the product.
--

CREATE TABLE public.tax_rates (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    -- As the shopper reads it: VAT, MwSt., Sales tax.
    name character varying(40) NOT NULL,
    country character varying(2) NOT NULL,
    -- A state's or province's code; NULL = the whole country.
    region character varying(3),
    -- Its name: an address may hold either.
    region_name character varying(60),
    tax_class character varying(10) DEFAULT 'standard'::character varying NOT NULL,
    -- Percent.
    rate numeric(6,3) NOT NULL,
    -- A region's rate that is charged besides the country's, not in its place (Quebec).
    on_top boolean DEFAULT false NOT NULL,
    on_shipping boolean DEFAULT true NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
