-- document-service: tables. Load order comes from infra/scripts/db-files.mjs.

-- Generated from live RDS jeffi_stores on 2026-06-30
-- Schema-only dump, no owner, no acl


--
-- Name: grn_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.grn_items (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    grn_id uuid,
    po_item_id uuid,
    product_id uuid,
    variant_id uuid,
    sub_variant_id uuid,
    quantity_received numeric(14,3) NOT NULL,
    unit_cost numeric(12,2) NOT NULL,
    purchase_unit_factor numeric(14,6) DEFAULT 1 NOT NULL
);


--
-- Name: grns; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.grns (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    grn_number character varying(50) NOT NULL,
    po_id uuid,
    supplier_id uuid,
    received_date date DEFAULT CURRENT_DATE NOT NULL,
    notes text,
    created_at timestamp with time zone DEFAULT now(),
    -- The supplier's shipment these goods came with, when received against one.
    shipment_id uuid
);


--
-- Name: inventory_transactions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.inventory_transactions (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    product_id uuid,
    variant_id uuid,
    transaction_type character varying(50) NOT NULL,
    quantity_change numeric(14,3) NOT NULL,
    quantity_after numeric(14,3) NOT NULL,
    reference_type character varying(50),
    reference_id uuid,
    notes text,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now(),
    sub_variant_id uuid,
    unit_id uuid,
    unit_label character varying(80),
    unit_factor numeric(14,6),
    quantity_in_unit numeric(14,6),
    lot_number character varying(100),
    expiry_date date,
    serial_number character varying(100),
    batch_id uuid
);


--
-- Name: shelf_locations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.shelf_locations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    warehouse_id uuid NOT NULL,
    aisle_code text NOT NULL,
    rack_code text NOT NULL,
    shelf_code text NOT NULL,
    bin_code text,
    display_code text NOT NULL,
    notes text,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: shelf_stock_transactions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.shelf_stock_transactions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    location_id uuid,
    product_id uuid NOT NULL,
    variant_id uuid,
    sub_variant_id uuid,
    quantity_change integer NOT NULL,
    quantity_after integer NOT NULL,
    reason text,
    reference_id uuid,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: warehouses; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.warehouses (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    code text NOT NULL,
    address text,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    -- The single warehouse entity (admin Warehouses section): ship-from identity, pushed to each delivery
    -- provider as a pickup location (warehouse_provider_locations). Shelving bins stay under it.
    contact_name text,
    phone text,
    email text,
    address_line2 text,
    city text,
    state text,
    pincode text,
    country text DEFAULT 'India' NOT NULL,
    gstin text,
    is_default boolean DEFAULT false NOT NULL,
    opens_at time without time zone,
    closes_at time without time zone,
    cutoff_time time without time zone,
    working_days smallint[] DEFAULT '{1,2,3,4,5,6}'::smallint[] NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: po_drafts; Type: TABLE; Schema: public; Owner: -
-- Autosave target for the "new PO" wizard. Create-PO promotes draft → real
-- purchase_orders + po_line_items rows in one transaction and stamps
-- promoted_po_id. Partial unique index enforces one open draft per admin.

CREATE TABLE public.po_drafts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    admin_id uuid NOT NULL,
    supplier_id uuid,
    order_date date,
    expected_date date,
    status character varying(32),
    notes text,
    line_items jsonb DEFAULT '[]'::jsonb NOT NULL,
    promoted_po_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: po_receive_drafts; Type: TABLE; Schema: public; Owner: -
-- Autosave scans / qty-counts / serials for an open PO-receive flow.
-- Post-Receipt is the sole action that writes stock_movements / serials.
-- One open draft per PO.

CREATE TABLE public.po_receive_drafts (
    po_id uuid NOT NULL,
    admin_id uuid NOT NULL,
    line_items jsonb DEFAULT '[]'::jsonb NOT NULL,
    serials jsonb DEFAULT '[]'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);
