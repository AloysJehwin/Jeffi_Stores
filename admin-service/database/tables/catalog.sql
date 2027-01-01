-- admin-service: tables. Load order comes from infra/scripts/db-files.mjs.

-- Generated from live RDS jeffi_stores on 2026-06-30
-- Schema-only dump, no owner, no acl


--
-- Name: brands; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.brands (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    name character varying(100) NOT NULL,
    slug character varying(100) NOT NULL,
    logo_url character varying(500),
    description text,
    website character varying(255),
    is_active boolean DEFAULT true,
    created_at timestamp with time zone DEFAULT now(),
    return_allowed boolean DEFAULT true NOT NULL,
    return_window_days integer DEFAULT 7 NOT NULL,
    replacement_allowed boolean DEFAULT true NOT NULL,
    replacement_window_days integer DEFAULT 7 NOT NULL,
    is_draft boolean DEFAULT false NOT NULL,
    -- Profile (infra/docs/BRAND_CATEGORY_PLAN.md §3.1). Origin, maker, warranty and lead time are product defaults.
    updated_at timestamp with time zone DEFAULT now(),
    legal_name character varying(255),
    aliases text[] DEFAULT '{}'::text[] NOT NULL,
    tagline character varying(160),
    story text,
    brand_type character varying(20) DEFAULT 'manufacturer'::character varying NOT NULL,
    logo_dark_url character varying(500),
    logo_square_url character varying(500),
    banner_desktop_url text,
    banner_mobile_url text,
    brand_color character varying(7),
    is_featured boolean DEFAULT false NOT NULL,
    display_order integer DEFAULT 0 NOT NULL,
    country_of_origin character varying(2),
    founded_year smallint,
    headquarters character varying(255),
    manufacturer_name character varying(255),
    manufacturer_address text,
    importer_name character varying(255),
    importer_address text,
    packer_name character varying(255),
    packer_address text,
    consumer_care text,
    default_warranty_months integer,
    default_warranty_type character varying(30),
    warranty_terms text,
    service_phone character varying(30),
    service_email character varying(255),
    service_url character varying(500),
    return_policy_note text,
    default_lead_time_days integer,
    social_links jsonb DEFAULT '{}'::jsonb NOT NULL,
    catalogue_pdf_url text,
    meta_title character varying(160),
    meta_description character varying(320),
    seo_content text,
    seo_noindex boolean DEFAULT false NOT NULL
);


--
-- Name: brand_drafts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.brand_drafts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    author_admin_id uuid,
    title character varying(120),
    base jsonb,
    base_revision integer DEFAULT 0 NOT NULL,
    brand_id uuid NOT NULL,
    fields jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT brand_drafts_pkey PRIMARY KEY (id)
);


--
-- Name: categories; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.categories (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    name character varying(100) NOT NULL,
    slug character varying(100) NOT NULL,
    description text,
    image_url character varying(500),
    parent_category_id uuid,
    display_order integer DEFAULT 0,
    is_active boolean DEFAULT true,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    sku_prefix character varying(10),
    google_product_category character varying(255),
    icon_name character varying(100),
    return_allowed boolean DEFAULT true,
    return_window_days integer DEFAULT 7,
    replacement_allowed boolean DEFAULT true,
    replacement_window_days integer DEFAULT 7,
    hero_image_mobile text,
    hero_image_desktop text,
    is_draft boolean DEFAULT false NOT NULL,
    reorder_interval_days integer,
    -- Profile (infra/docs/BRAND_CATEGORY_PLAN.md §3.2). default_* prefill new products; HSN/GST/UQC also back invoices.
    short_name character varying(40),
    tagline character varying(160),
    show_in_nav boolean DEFAULT true NOT NULL,
    is_featured boolean DEFAULT false NOT NULL,
    banner_link_url text,
    default_sort character varying(20),
    listing_layout character varying(10) DEFAULT 'grid'::character varying NOT NULL,
    meta_title character varying(160),
    meta_description character varying(320),
    seo_content text,
    seo_noindex boolean DEFAULT false NOT NULL,
    product_title_template character varying(255),
    default_hsn_code character varying(8),
    hsn_prefixes text[] DEFAULT '{}'::text[] NOT NULL,
    default_gst_rate numeric(5,2),
    default_uqc character varying(3),
    default_tax_class character varying(30),
    default_handling_days integer,
    default_shipping_class character varying(30),
    default_package_type character varying(30),
    cod_allowed boolean,
    non_returnable_reason text,
    -- The parent category whose switch took this one off sale; clear_off_with() empties it.
    off_with uuid
);


--
-- Name: category_faqs; Type: TABLE; Schema: public; Owner: -
-- FAQs shown on a category page (FAQPage JSON-LD); same shape as product_faqs.
--

CREATE TABLE public.category_faqs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    category_id uuid NOT NULL,
    question text NOT NULL,
    answer text NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    published boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: category_drafts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.category_drafts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    author_admin_id uuid,
    title character varying(120),
    base jsonb,
    base_revision integer DEFAULT 0 NOT NULL,
    category_id uuid NOT NULL,
    fields jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT category_drafts_pkey PRIMARY KEY (id)
);


--
-- Name: gallery_images; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.gallery_images (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    image_url character varying(500) NOT NULL,
    thumbnail_url character varying(500),
    s3_key character varying(500) NOT NULL,
    s3_thumbnail_key character varying(500),
    s3_bucket character varying(100),
    file_name character varying(255),
    file_size integer,
    mime_type character varying(100) DEFAULT 'image/jpeg'::character varying,
    width integer,
    height integer,
    blurhash character varying(64),
    source_url character varying(1000),
    created_at timestamp with time zone DEFAULT now(),
    custom_name character varying(255),
    category_id uuid,
    tenant_id uuid,
    media_kind text DEFAULT 'image'::text NOT NULL,
    source text DEFAULT 'upload'::text NOT NULL,
    prompt_text text,
    model_name text,
    credit jsonb
);


--
-- Name: product_images; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.product_images (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    product_id uuid,
    image_url character varying(500) NOT NULL,
    thumbnail_url character varying(500),
    s3_bucket character varying(100),
    s3_key character varying(500),
    s3_thumbnail_key character varying(500),
    file_name character varying(255) NOT NULL,
    file_size integer,
    mime_type character varying(100),
    width integer,
    height integer,
    blurhash character varying(64),
    alt_text character varying(255),
    display_order integer DEFAULT 0,
    is_primary boolean DEFAULT false,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: product_media; Type: TABLE; Schema: public; Owner: -
-- Media of a product, a variant or a sub-variant (exactly one owner). root_product_id is the product
-- at any scope. Images at product / variant scope are also kept in product_images / variant_images
-- (same id) while readers move over. spin_360 keeps its frames in metadata.frames; model_3d keeps
-- the GLB in url and an optional USDZ in metadata.usdz_url.
--

CREATE TABLE public.product_media (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    root_product_id uuid NOT NULL,
    product_id uuid,
    variant_id uuid,
    sub_variant_id uuid,
    kind character varying(20) NOT NULL,
    url text NOT NULL,
    s3_key text,
    thumbnail_url text,
    s3_thumbnail_key text,
    file_name character varying(255),
    mime character varying(120),
    size_bytes bigint,
    width integer,
    height integer,
    duration_seconds numeric(8,2),
    alt character varying(255),
    caption character varying(500),
    sort_order integer DEFAULT 0 NOT NULL,
    is_primary boolean DEFAULT false NOT NULL,
    status character varying(12) DEFAULT 'ready'::character varying NOT NULL,
    metadata jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: product_faqs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.product_faqs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    product_id uuid NOT NULL,
    question text NOT NULL,
    answer text NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    published boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: product_files; Type: TABLE; Schema: public; Owner: -
--
-- Name: product_addons; Type: TABLE; Schema: public; Owner: -
--
-- Paid services (fitting, installation) and warranty / guarantee plans sold with a product.
-- Defined once per product; product_addon_targets switches them off or reprices them per variant / sub-variant.
-- price is per unit and includes GST (what the shopper pays); per_unit = false charges it once per cart line.

CREATE TABLE public.product_addons (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    product_id uuid NOT NULL,
    kind character varying(10) NOT NULL,
    name character varying(160) NOT NULL,
    description text,
    price numeric(12,2) NOT NULL,
    gst_rate numeric(5,2) DEFAULT 18 NOT NULL,
    hsn_code character varying(20),
    duration_months integer,
    cover_type character varying(10),
    per_unit boolean DEFAULT true NOT NULL,
    applies_to_all boolean DEFAULT true NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    gst_from_product boolean DEFAULT false NOT NULL
);


--
-- Name: product_addon_targets; Type: TABLE; Schema: public; Owner: -
--
-- One sellable leaf (variant, or sub-variant of it) of an add-on's product: on/off and an optional price.
-- A leaf with no row follows product_addons.applies_to_all at the add-on's own price.

CREATE TABLE public.product_addon_targets (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    addon_id uuid NOT NULL,
    variant_id uuid,
    sub_variant_id uuid,
    enabled boolean DEFAULT true NOT NULL,
    price numeric(12,2)
);


--
-- Private digital files for a product, delivered through the authenticated vault host.
-- Never joined by public/storefront product queries (unlike products.download_url, which leaked).
-- storage_key is composed server-side as t/{tenantId}/products/{productId}/{fileId}; the bucket is
-- private (Block Public Access) and files are served only via short-lived presigned GETs.

CREATE TABLE public.product_files (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    product_id uuid NOT NULL,
    kind character varying(10) DEFAULT 'other'::character varying NOT NULL,
    status character varying(12) DEFAULT 'uploading'::character varying NOT NULL,
    downloadable boolean DEFAULT false NOT NULL,
    storage_driver character varying(8) DEFAULT 's3'::character varying NOT NULL,
    storage_key character varying(512) NOT NULL,
    display_name character varying(255) NOT NULL,
    original_name character varying(255),
    mime_type character varying(120) NOT NULL,
    size_bytes bigint DEFAULT 0 NOT NULL,
    checksum_sha256 character varying(64),
    duration_seconds integer,
    page_count integer,
    display_order integer DEFAULT 0 NOT NULL,
    uploaded_by uuid,
    draft_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: product_sub_variants; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.product_sub_variants (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    variant_id uuid NOT NULL,
    product_id uuid NOT NULL,
    sku character varying(100) NOT NULL,
    sub_variant_name character varying(255) NOT NULL,
    price numeric(12,2),
    mrp numeric(12,2),
    price_ex_gst numeric(12,2),
    mrp_ex_gst numeric(12,2),
    attributes jsonb,
    is_active boolean DEFAULT true,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    inventory_quantity numeric(14,3) DEFAULT 0 NOT NULL,
    discount_pct numeric(5,2) DEFAULT 0 NOT NULL,
    made_by_us boolean DEFAULT false NOT NULL,
    stock_status character varying(20) DEFAULT 'In Stock'::character varying NOT NULL,
    supplier_id uuid,
    weight_grams integer,
    length_cm numeric(6,2),
    breadth_cm numeric(6,2),
    height_cm numeric(6,2),
    package_type character varying(30),
    subscription_price numeric(12,2),
    subscription_prices jsonb DEFAULT '{}'::jsonb NOT NULL,
    use_own_media boolean DEFAULT false NOT NULL,
    -- Identifiers of its own: marketplaces list each sub-variant as a SKU.
    gtin character varying(50),
    mpn character varying(100),
    asin character varying(20),
    asin_match character varying(16),
    -- Where the GTIN came from (amazon, brand_sheet, scan, manual) and how sure the match was.
    gtin_source character varying(16),
    gtin_confidence character varying(16),
    gtin_updated_at timestamp with time zone,
    -- Added to the product's delivery time and charged once per order line; NULL falls back to the variant.
    extra_delivery_days integer,
    extra_delivery_charge numeric(10,2),
    CONSTRAINT product_sub_variants_stock_status_check CHECK (((stock_status)::text = ANY ((ARRAY['In Stock'::character varying, 'Low Stock'::character varying, 'Out of Stock'::character varying])::text[])))
);


--
-- Name: product_unit_rules; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.product_unit_rules (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    product_unit_id uuid NOT NULL,
    rule_type text NOT NULL,
    config jsonb NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    priority integer DEFAULT 100 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT product_unit_rules_rule_type_check CHECK ((rule_type = ANY (ARRAY['tiered_price'::text, 'gst_threshold'::text, 'bonus_qty'::text, 'bundle_split'::text, 'physical_variance'::text])))
);


--
-- Name: product_units; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.product_units (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    product_id uuid NOT NULL,
    variant_id uuid,
    unit character varying(20) NOT NULL,
    factor numeric(14,6) NOT NULL,
    is_base boolean DEFAULT false NOT NULL,
    is_purchase_default boolean DEFAULT false NOT NULL,
    price_override numeric(14,4),
    display_label character varying(80),
    notes text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    dimension character varying(20) DEFAULT 'count'::character varying NOT NULL,
    conversion_meta jsonb,
    sub_variant_id uuid,
    min_qty numeric(14,4) DEFAULT 1 NOT NULL,
    max_qty numeric(14,4),
    qty_step numeric(14,4) DEFAULT 1 NOT NULL,
    CONSTRAINT product_units_dimension_check CHECK (((dimension)::text = ANY ((ARRAY['count'::character varying, 'length'::character varying, 'area'::character varying, 'volume'::character varying, 'weight'::character varying, 'custom'::character varying])::text[]))),
    CONSTRAINT product_units_factor_check CHECK ((factor > (0)::numeric))
);


--
-- Name: product_variants; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.product_variants (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    product_id uuid,
    sku character varying(100) NOT NULL,
    variant_name character varying(255) NOT NULL,
    price numeric(12,2),
    attributes jsonb,
    is_active boolean DEFAULT true,
    created_at timestamp with time zone DEFAULT now(),
    mrp numeric(12,2),
    price_ex_gst numeric(12,2),
    mpn character varying(100),
    gtin character varying(50),
    asin character varying(20),
    asin_match character varying(16),
    gtin_source character varying(16),
    gtin_confidence character varying(16),
    gtin_updated_at timestamp with time zone,
    isbn character varying(20),
    pricing_type character varying(20) DEFAULT 'unit'::character varying NOT NULL,
    unit character varying(20),
    numeric_value numeric(10,3),
    updated_at timestamp with time zone DEFAULT now(),
    weight_grams integer DEFAULT 500,
    length_cm numeric(6,2) DEFAULT 10,
    breadth_cm numeric(6,2) DEFAULT 10,
    height_cm numeric(6,2) DEFAULT 10,
    package_type character varying(30),
    cost_price numeric(12,2) DEFAULT 0,
    inventory_quantity numeric(14,3) DEFAULT 0 NOT NULL,
    mrp_ex_gst numeric(12,2),
    variant_type character varying(100),
    sub_variant_type text,
    sub_variant_type_on boolean DEFAULT false NOT NULL,
    use_own_images boolean DEFAULT false NOT NULL,
    discount_pct numeric(5,2) DEFAULT 0 NOT NULL,
    made_by_us boolean DEFAULT false NOT NULL,
    stock_decimal_precision smallint DEFAULT 0 NOT NULL,
    sell_unit_id uuid,
    supplier_id uuid,
    stock_status character varying(20) DEFAULT 'In Stock'::character varying NOT NULL,
    subscription_price numeric(12,2),
    subscription_prices jsonb DEFAULT '{}'::jsonb NOT NULL,
    -- Added to the product's delivery time and charged once per order line; NULL = none.
    extra_delivery_days integer,
    extra_delivery_charge numeric(10,2),
    CONSTRAINT product_variants_stock_status_check CHECK (((stock_status)::text = ANY ((ARRAY['In Stock'::character varying, 'Low Stock'::character varying, 'Out of Stock'::character varying])::text[])))
);


--
-- Name: products; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.products (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    category_id uuid,
    brand_id uuid,
    data_source character varying(24) DEFAULT 'manual'::character varying NOT NULL,
    sku character varying(100) NOT NULL,
    name character varying(255) NOT NULL,
    slug character varying(255) NOT NULL,
    description text,
    short_description character varying(500),
    base_price numeric(12,2) NOT NULL,
    price_ex_gst numeric(12,2),
    currency character varying(10) DEFAULT 'INR'::character varying,
    weight numeric(10,2),
    dimensions character varying(100),
    material character varying(100),
    finish character varying(100),
    size character varying(100),
    is_featured boolean DEFAULT false,
    is_active boolean DEFAULT true,
    views_count integer DEFAULT 0,
    sales_count integer DEFAULT 0,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    search_vector tsvector,
    mrp numeric(12,2),
    gst_percentage numeric(5,2) DEFAULT 18,
    hsn_code character varying(20),
    has_variants boolean DEFAULT false,
    variant_type character varying(50),
    mpn character varying(100),
    gtin character varying(50),
    weight_grams integer DEFAULT 500,
    length_cm numeric(6,2) DEFAULT 10,
    breadth_cm numeric(6,2) DEFAULT 10,
    height_cm numeric(6,2) DEFAULT 10,
    package_type character varying(30),
    cost_price numeric(12,2) DEFAULT 0,
    inventory_quantity numeric(14,3) DEFAULT 0 NOT NULL,
    inventory_sync boolean DEFAULT false NOT NULL,
    low_stock_threshold numeric(14,3),
    mrp_ex_gst numeric(12,2),
    sub_variant_type character varying(100),
    ai_description text,
    ai_use_cases text[],
    ai_enriched_at timestamp with time zone,
    ai_keywords text[],
    ai_who_uses_it text,
    ai_application text,
    ai_product_type text,
    ai_features text[],
    ai_search_tags text[],
    discount_pct numeric(5,2) DEFAULT 0 NOT NULL,
    -- The store makes it itself: no supplier, no buying price (lib made-by-us.ts). On an option it counts for that option only.
    made_by_us boolean DEFAULT false NOT NULL,
    sell_unit_id uuid,
    stock_status character varying(20) DEFAULT 'In Stock'::character varying NOT NULL,
    extra_delivery_days integer DEFAULT 0 NOT NULL,
    -- Identification & Compliance
    barcode character varying(50),
    isbn character varying(20),
    asin character varying(20),
    asin_match character varying(16),
    gtin_source character varying(16),
    gtin_confidence character varying(16),
    gtin_updated_at timestamp with time zone,
    brand_part_number character varying(100),
    country_of_origin character varying(2),
    shelf_life_days integer,
    -- Physical Attributes
    color character varying(100),
    color_hex character varying(7),
    volume_ml numeric(10,2),
    net_weight_grams integer,
    volumetric_weight_grams integer,
    fragile boolean DEFAULT false NOT NULL,
    hazardous boolean DEFAULT false NOT NULL,
    flammable boolean DEFAULT false NOT NULL,
    perishable boolean DEFAULT false NOT NULL,
    -- Certifications & Standards
    certifications text[],
    compliance_standard character varying(100),
    safety_rating character varying(100),
    warranty_months integer,
    warranty_type character varying(30),
    -- Condition & Lifecycle
    condition character varying(20) DEFAULT 'new'::character varying NOT NULL,
    is_cod_allowed boolean DEFAULT false NOT NULL,
    launch_date date,
    discontinue_date date,
    sort_order integer DEFAULT 0 NOT NULL,
    -- Shipping & Logistics
    handling_days integer DEFAULT 2 NOT NULL,
    shipping_class character varying(30) DEFAULT 'standard'::character varying NOT NULL,
    is_oversized boolean DEFAULT false NOT NULL,
    -- Digital / Content
    is_digital boolean DEFAULT false NOT NULL,
    download_url text,
    license_type character varying(30),
    file_format character varying(50),
    platform_compatibility text[],
    -- Subscriptions
    is_subscription boolean DEFAULT false NOT NULL,
    subscription_interval character varying(20),
    subscription_price numeric(12,2),
    subscription_price_ex_gst numeric(12,2),
    subscription_prices jsonb DEFAULT '{}'::jsonb NOT NULL,
    subscription_intervals text[] DEFAULT '{}'::text[] NOT NULL,
    subscription_total_cycles integer,
    subscription_min_cycles integer,
    subscription_discount_type character varying(10),
    subscription_discount_value numeric(12,2),
    -- Digital delivery (vault). download_url is retained for back-compat but no longer written/exposed;
    -- real digital files live in the private product_files table below.
    downloadable boolean DEFAULT false NOT NULL,
    age_rating character varying(16),
    -- Bundling
    is_bundle boolean DEFAULT false NOT NULL,
    bundle_items jsonb,
    -- SEO & Merchandising
    meta_title character varying(160),
    meta_description character varying(320),
    meta_keywords text[],
    is_searchable boolean DEFAULT true NOT NULL,
    -- Ribbon on the product's photos and cards: auto (the sale/offer label), custom (ribbon_text in ribbon_tone) or none.
    ribbon_mode character varying(8) DEFAULT 'auto'::character varying NOT NULL,
    ribbon_text character varying(24),
    ribbon_tone character varying(12),
    -- Tax & Finance
    tax_class character varying(30) DEFAULT 'standard'::character varying NOT NULL,
    inclusive_tax boolean DEFAULT false NOT NULL,
    -- Age / Audience
    age_min integer,
    age_max integer,
    target_gender character varying(20),
    target_audience text[],
    -- Serialization & Specs
    serialized boolean DEFAULT false NOT NULL,
    grade character varying(50),
    -- Legal Metrology (packaged commodities declarations)
    manufacturer_name character varying(255),
    manufacturer_address text,
    packer_name character varying(255),
    packer_address text,
    importer_name character varying(255),
    importer_address text,
    consumer_care text,
    mfg_month_year character varying(7),
    net_quantity numeric(12,3),
    net_quantity_unit character varying(20),
    best_before character varying(100),
    -- Commercial
    model_number character varying(100),
    series character varying(100),
    moq integer,
    pack_size character varying(100),
    lead_time_days integer,
    return_window_days integer,
    replacement_policy text,
    -- Usage
    in_the_box text,
    usage_instructions text,
    care_instructions text,
    safety_warnings text,
    -- Internal (never shown to shoppers)
    internal_notes text,
    source_url text,
    specifications jsonb,
    image_url text,
    supplier_id uuid,
    is_draft boolean DEFAULT false NOT NULL,
    -- Channel standard (infra/docs/plans/CHANNEL_PRODUCT_STANDARD.md): axis kinds (NULL: inferred from the labels) and
    -- attributes from the registry in lib/channel-standard/attributes.ts.
    variant_axis character varying(24),
    sub_variant_axis character varying(24),
    standard_attributes jsonb DEFAULT '{}'::jsonb NOT NULL,
    -- The category or brand whose switch took it off sale (lib/catalog/on-sale-switch.ts); clear_off_with() empties it.
    off_with uuid,
    CONSTRAINT products_stock_status_check CHECK (((stock_status)::text = ANY ((ARRAY['In Stock'::character varying, 'Low Stock'::character varying, 'Out of Stock'::character varying])::text[])))
);


--
-- Name: product_batches; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.product_batches (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    product_id uuid NOT NULL,
    variant_id uuid,
    sub_variant_id uuid,
    lot_number character varying(100),
    manufacture_date date,
    expiry_date date,
    quantity numeric(14,3) DEFAULT 0 NOT NULL,
    notes text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    grn_id uuid,
    quantity_remaining numeric(14,3) DEFAULT 0 NOT NULL,
    location_id uuid
);


--
-- Name: product_serials; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.product_serials (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    product_id uuid NOT NULL,
    variant_id uuid,
    sub_variant_id uuid,
    batch_id uuid,
    grn_id uuid,
    serial_number character varying(100) NOT NULL,
    receive_seq integer,
    status character varying(20) DEFAULT 'in_stock'::character varying NOT NULL,
    order_id uuid,
    order_item_id uuid,
    notes text,
    received_at timestamp with time zone DEFAULT now() NOT NULL,
    sold_at timestamp with time zone,
    returned_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT product_serials_status_check CHECK ((status = ANY (ARRAY['in_stock'::text, 'sold'::text, 'returned'::text, 'damaged'::text, 'lost'::text]))),
    CONSTRAINT product_serials_pkey PRIMARY KEY (id)
);


--
-- Name: product_drafts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.product_drafts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    author_admin_id uuid,
    title character varying(120),
    base jsonb,
    base_revision integer DEFAULT 0 NOT NULL,
    product_id uuid NOT NULL,
    fields jsonb DEFAULT '{}'::jsonb NOT NULL,
    variants jsonb DEFAULT '[]'::jsonb NOT NULL,
    images jsonb DEFAULT '[]'::jsonb NOT NULL,
    sub_variants jsonb DEFAULT '[]'::jsonb NOT NULL,
    units jsonb DEFAULT '[]'::jsonb NOT NULL,
    variant_images jsonb DEFAULT '[]'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT product_drafts_pkey PRIMARY KEY (id)
);


--
-- Name: supplier_drafts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.supplier_drafts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    author_admin_id uuid,
    title character varying(120),
    base jsonb,
    base_revision integer DEFAULT 0 NOT NULL,
    supplier_id uuid NOT NULL,
    fields jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT supplier_drafts_pkey PRIMARY KEY (id)
);


--
-- Name: variant_images; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.variant_images (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    variant_id uuid NOT NULL,
    image_url character varying(500) NOT NULL,
    thumbnail_url character varying(500),
    s3_bucket character varying(100),
    s3_key character varying(500),
    s3_thumbnail_key character varying(500),
    file_name character varying(255) NOT NULL,
    file_size integer,
    mime_type character varying(100),
    width integer,
    height integer,
    blurhash character varying(64),
    alt_text character varying(255),
    display_order integer DEFAULT 0,
    is_primary boolean DEFAULT false,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: controls_operation_log; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.controls_operation_log (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    operation text NOT NULL,
    product_ids uuid[] NOT NULL,
    value jsonb,
    snapshot jsonb,
    applied_by text,
    admin_id uuid,
    product_count integer DEFAULT 0 NOT NULL,
    is_rollback boolean DEFAULT false NOT NULL,
    rolled_back_at timestamp with time zone,
    rolled_back_by text,
    applied_at timestamp with time zone DEFAULT now() NOT NULL,
    target character varying(12) DEFAULT 'products'::character varying NOT NULL,
    status character varying(10) DEFAULT 'done'::character varying NOT NULL,
    options jsonb,
    total integer DEFAULT 0 NOT NULL,
    processed integer DEFAULT 0 NOT NULL,
    failed_count integer DEFAULT 0 NOT NULL,
    failures jsonb DEFAULT '[]'::jsonb NOT NULL,
    error text,
    rollback_of uuid,
    heartbeat_at timestamp with time zone,
    finished_at timestamp with time zone,
    changed_count integer DEFAULT 0 NOT NULL,
    changed_since jsonb DEFAULT '[]'::jsonb NOT NULL,
    CONSTRAINT controls_operation_log_pkey PRIMARY KEY (id)
);


-- Status of the bulk product-image change before Controls runs became jobs on controls_operation_log
-- (29 Dec 2026). Nothing writes it any more; kept for its old rows.
CREATE TABLE public.bulk_image_jobs (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    status character varying(20) DEFAULT 'pending'::character varying NOT NULL,
    operation character varying(40) NOT NULL,
    total integer DEFAULT 0 NOT NULL,
    done integer DEFAULT 0 NOT NULL,
    skipped integer DEFAULT 0 NOT NULL,
    slot integer,
    log_id uuid,
    error text,
    admin_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT bulk_image_jobs_pkey PRIMARY KEY (id)
);


-- Drop stale non-partial unique constraint superseded by partial indexes
-- uniq_product_units_product_unit + uniq_product_units_variant_own_unit
ALTER TABLE product_units DROP CONSTRAINT IF EXISTS product_units_product_id_unit_key;


--
-- Name: hero_slides; Type: TABLE; Schema: public; Owner: -
-- Admin-managed homepage hero carousel slides. Supports both category-linked and
-- fully custom slides. The CTA link is either a manual URL (cta_url) or built from
-- the assigned product filters (filter_* columns -> /products?...). Managed from
-- Site Controls -> Hero Slides.
--

CREATE TABLE public.hero_slides (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    title character varying(255) NOT NULL,
    subtitle character varying(500),
    badge_text character varying(100),
    badge_color character varying(30) DEFAULT 'bg-primary-500'::character varying,
    image_url text,
    image_url_mobile text,
    blurhash character varying(64),
    blurhash_mobile character varying(64),
    -- Optional MP4/WebM banner; image_url is its poster.
    video_url text,
    cta_label character varying(100),
    cta_url text,
    filter_category character varying(255),
    filter_brand character varying(255),
    filter_grade character varying(255),
    filter_material character varying(255),
    filter_min_price numeric(12,2),
    filter_max_price numeric(12,2),
    filter_in_stock boolean DEFAULT false NOT NULL,
    filter_on_sale boolean DEFAULT false NOT NULL,
    display_order integer DEFAULT 0 NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    -- Which storefront shows the slide: desktop web, phone browsers or the app (each has its own carousel).
    surface character varying(10) DEFAULT 'web'::character varying NOT NULL,
    -- The store's homepage or the business homepage (/business and the app's business store).
    audience character varying(10) DEFAULT 'store'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT hero_slides_pkey PRIMARY KEY (id)
);


--
-- Name: product_offers; Type: TABLE; Schema: public; Owner: -
-- Marketing offers (e.g. Diwali) shown as a home-page slider; each links to /products?offer=<slug>.

CREATE TABLE public.product_offers (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    slug character varying(255) NOT NULL,
    title character varying(255) NOT NULL,
    subtitle character varying(500),
    badge_text character varying(100),
    badge_color character varying(30) DEFAULT 'bg-primary-500'::character varying,
    image_url text,
    image_url_mobile text,
    blurhash character varying(64),
    blurhash_mobile character varying(64),
    image_url_card text,
    blurhash_card character varying(64),
    -- Optional MP4/WebM per slot; image_url_card / image_url are their posters.
    video_url_card text,
    video_url text,
    cta_label character varying(100),
    starts_at timestamp with time zone,
    ends_at timestamp with time zone,
    display_order integer DEFAULT 0 NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT product_offers_pkey PRIMARY KEY (id),
    CONSTRAINT product_offers_slug_key UNIQUE (slug)
);


--
-- Name: product_offer_items; Type: TABLE; Schema: public; Owner: -
-- Join: which products belong to a marketing offer.

CREATE TABLE public.product_offer_items (
    offer_id uuid NOT NULL,
    product_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT product_offer_items_pkey PRIMARY KEY (offer_id, product_id)
);


--
-- Name: offer_drafts; Type: TABLE; Schema: public; Owner: -
-- Draft layer for admin offers editor. Autosave writes here; Publish promotes
-- to product_offers + product_offer_items in one transaction.

CREATE TABLE public.offer_drafts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    author_admin_id uuid,
    title character varying(120),
    base jsonb,
    base_revision integer DEFAULT 0 NOT NULL,
    offer_id uuid NOT NULL,
    fields jsonb DEFAULT '{}'::jsonb NOT NULL,
    products jsonb DEFAULT '[]'::jsonb NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: homepage_sections; Type: TABLE; Schema: public; Owner: -
-- The allowed `type` values are a CHECK in constraints.sql (homepage_sections_type_check), not
-- inline: the tenant fan-out turns CREATE TABLE into IF NOT EXISTS, so an inline CHECK never
-- changes on an existing tenant, whereas CHECKs in constraints.sql are re-applied every run.
--

CREATE TABLE public.homepage_sections (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    type text NOT NULL,
    title character varying(255),
    subtitle character varying(500),
    eyebrow character varying(100),
    cta_label character varying(100),
    cta_url text,
    config jsonb DEFAULT '{}'::jsonb NOT NULL,
    display_order integer DEFAULT 0 NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    starts_at timestamp with time zone,
    ends_at timestamp with time zone,
    -- Which storefront the section is part of: desktop web, phone browsers or the app (separate layouts).
    surface character varying(10) DEFAULT 'web'::character varying NOT NULL,
    -- The homepage, or a listing (products, category, brand) where it sits between the products.
    page character varying(16) DEFAULT 'home'::character varying NOT NULL,
    -- The store's pages, or the business homepage (/business and the app's business store; home only).
    audience character varying(10) DEFAULT 'store'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT homepage_sections_pkey PRIMARY KEY (id),
    CONSTRAINT homepage_sections_window_check CHECK ((ends_at IS NULL OR starts_at IS NULL OR ends_at > starts_at))
);


--
-- Name: homepage_draft_branches; Type: TABLE; Schema: public; Owner: -
-- Unpublished copies of homepage_sections + hero_slides, several at once. Publish merges one into
-- the live tables (three-way, per row id) against `base`, the live it started from.
--

CREATE TABLE public.homepage_draft_branches (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    homepage_id uuid DEFAULT '00000000-0000-0000-0000-000000000000'::uuid NOT NULL,
    author_admin_id uuid,
    title character varying(120),
    base jsonb,
    base_revision integer DEFAULT 0 NOT NULL,
    sections jsonb DEFAULT '[]'::jsonb NOT NULL,
    hero_slides jsonb DEFAULT '[]'::jsonb NOT NULL,
    updated_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: gallery_videos; Type: TABLE; Schema: public; Owner: -
-- Tenant-scoped video media (upload / AI / import); mirrors gallery_images shape. url carries the
-- public CDN or signed URL the UI renders; tenant_id is nullable during the backfill window.
--

CREATE TABLE public.gallery_videos (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid,
    s3_bucket text NOT NULL,
    s3_key text NOT NULL,
    url text NOT NULL,
    mime text DEFAULT 'video/mp4'::text NOT NULL,
    duration_seconds numeric(6,2),
    aspect text,
    width integer,
    height integer,
    blurhash text,
    thumbnail_url text,
    prompt_text text,
    model_name text,
    source text DEFAULT 'upload'::text NOT NULL,
    category text,
    label text,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);
