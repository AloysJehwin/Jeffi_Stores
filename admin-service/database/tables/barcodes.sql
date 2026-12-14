-- GTIN sync: barcodes (GTIN/EAN) and ASINs found in Amazon's catalogue through the store's own Amazon connection.

-- Matches that need a person: name-only matches, conflicts with a barcode already set, one EAN on two units.
CREATE TABLE public.gtin_candidates (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    unit_level character varying(12) NOT NULL,
    unit_id uuid NOT NULL,
    product_id uuid NOT NULL,
    asin character varying(20) NOT NULL,
    ean character varying(14),
    title text,
    image_url text,
    amazon_brand text,
    amazon_part text,
    score numeric(6,2),
    reason character varying(16) NOT NULL,
    status character varying(10) DEFAULT 'pending'::character varying NOT NULL,
    run_id uuid,
    decided_by text,
    decided_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

-- One sync run: a dry run reports coverage and writes nothing; an apply run saves safe matches. Resumed from cursor.
CREATE TABLE public.gtin_sync_runs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    mode character varying(8) NOT NULL,
    brand_id uuid,
    product_id uuid,
    status character varying(10) DEFAULT 'queued'::character varying NOT NULL,
    cursor text,
    total integer DEFAULT 0 NOT NULL,
    processed integer DEFAULT 0 NOT NULL,
    counts jsonb DEFAULT '{}'::jsonb NOT NULL,
    samples jsonb DEFAULT '[]'::jsonb NOT NULL,
    error text,
    started_by text,
    heartbeat_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    finished_at timestamp with time zone
);

-- GS1 company prefixes the store trusts (or rejects) for a brand: Amazon's EAN is saved only under a trusted one.
CREATE TABLE public.brand_gtin_prefixes (
    brand_id uuid NOT NULL,
    prefix character varying(10) NOT NULL,
    status character varying(10) NOT NULL,
    source character varying(16) NOT NULL,
    decided_by text,
    decided_at timestamp with time zone DEFAULT now() NOT NULL
);
