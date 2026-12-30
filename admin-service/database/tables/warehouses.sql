-- admin-service: tables. Load order comes from infra/scripts/db-files.mjs.

--
-- Warehouses section (lib/warehouses). The warehouse itself is document-service's `warehouses`
-- (tables/inventory.sql there); these hang off it.
--

-- One row per warehouse and delivery provider: the pickup location registered there and how the last push went.
CREATE TABLE public.warehouse_provider_locations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    warehouse_id uuid NOT NULL,
    provider text NOT NULL,
    remote_name text,
    remote_id text,
    status text DEFAULT 'pending'::text NOT NULL,
    last_error text,
    attempts integer DEFAULT 0 NOT NULL,
    synced_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

-- Which warehouse holds a product (or one variant / sub-variant of it). Drives order routing.
CREATE TABLE public.product_warehouses (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    warehouse_id uuid NOT NULL,
    product_id uuid NOT NULL,
    variant_id uuid,
    sub_variant_id uuid,
    is_primary boolean DEFAULT false NOT NULL,
    stock_quantity numeric(14,3),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);
