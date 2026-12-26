--
-- eBay sales channel: what the other marketplace tables can't hold.
--

--
-- Name: ebay_offers; Type: TABLE; Schema: public; Owner: -
-- One of our SKUs on one eBay site: eBay's SKU (letters and digits, up to 50), its offer and listing,
-- a price typed for this site (wins over the site's rule) and what was last sent.
--

CREATE TABLE public.ebay_offers (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    product_id uuid NOT NULL,
    variant_id uuid,
    sub_variant_id uuid,
    our_sku text NOT NULL,
    site character varying(16) NOT NULL,
    ebay_sku character varying(50) NOT NULL,
    offer_id text,
    listing_id text,
    status character varying(16) DEFAULT 'draft'::character varying NOT NULL,
    typed_price numeric(12,2),
    sent_price numeric(12,2),
    currency character varying(3),
    sent_quantity integer,
    issues jsonb DEFAULT '[]'::jsonb NOT NULL,
    sent_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: ebay_category_choices; Type: TABLE; Schema: public; Owner: -
-- The eBay category staff confirmed for one of the store's categories on a site, with eBay's required
-- details for it (Taxonomy allows 5,000 calls a day) and the condition picked.
--

CREATE TABLE public.ebay_category_choices (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    category_id uuid,
    site character varying(16) NOT NULL,
    ebay_category_id text NOT NULL,
    ebay_category_name text,
    aspects jsonb DEFAULT '[]'::jsonb NOT NULL,
    condition character varying(40),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: ebay_order_contacts; Type: TABLE; Schema: public; Owner: -
-- The buyer's name, street, phone and mail of an eBay order, for our own courier's label. Kept apart from
-- the order so an eBay account deletion notice removes exactly this; the order, its amounts, its city,
-- region, postcode and country and any invoice issued stay as tax law asks.
--

CREATE TABLE public.ebay_order_contacts (
    order_id uuid NOT NULL,
    buyer_ref character varying(32),
    full_name text,
    address_line1 text,
    address_line2 text,
    city text,
    state text,
    postal_code text,
    country character varying(2),
    phone text,
    email text,
    ship_to_reference text,
    customs jsonb DEFAULT '[]'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);
