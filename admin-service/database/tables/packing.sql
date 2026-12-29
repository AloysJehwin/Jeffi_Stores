-- admin-service: tables. Load order comes from infra/scripts/db-files.mjs.

--
-- Packing station for outgoing orders (lib/packing, /admin/orders/packing).
--

-- The package catalogue (boxes, poly covers, tubes, ...): products pick one by code and the bench picks from it. Inner dimensions; tare is the empty package.
CREATE TABLE public.packaging_boxes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    kind text DEFAULT 'box'::text NOT NULL,
    code text,
    barcode text,
    length_cm numeric(8,2) NOT NULL,
    breadth_cm numeric(8,2) NOT NULL,
    height_cm numeric(8,2) NOT NULL,
    tare_grams integer DEFAULT 0 NOT NULL,
    max_weight_grams integer,
    cost numeric(10,2),
    is_active boolean DEFAULT true NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

-- One packed box of an order: what went in, its measured size and weight, and its AWB once booked.
CREATE TABLE public.order_packages (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    order_id uuid NOT NULL,
    pack_session_id uuid,
    warehouse_id uuid,
    box_id uuid,
    package_no smallint DEFAULT 1 NOT NULL,
    length_cm numeric(8,2),
    breadth_cm numeric(8,2),
    height_cm numeric(8,2),
    weight_grams integer,
    awb_number text,
    provider text,
    items jsonb DEFAULT '[]'::jsonb NOT NULL,
    sealed_at timestamp with time zone,
    label_printed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

-- One order (or one warehouse's part of a split order) on the bench, through dispatch.
CREATE TABLE public.pack_sessions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    order_id uuid NOT NULL,
    warehouse_id uuid,
    packer_id uuid,
    status text DEFAULT 'packing'::text NOT NULL,
    hold_reason text,
    hold_note text,
    task_id uuid,
    started_at timestamp with time zone DEFAULT now() NOT NULL,
    packed_at timestamp with time zone,
    labelled_at timestamp with time zone,
    awaiting_pickup_at timestamp with time zone,
    handed_over_at timestamp with time zone,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

-- Every scan and mark on the bench, in order. An undo stamps undone_at instead of deleting.
CREATE TABLE public.pack_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    session_id uuid NOT NULL,
    order_id uuid NOT NULL,
    order_item_id uuid,
    kind text NOT NULL,
    code text,
    quantity numeric(10,3) DEFAULT 1 NOT NULL,
    payload jsonb,
    admin_id uuid,
    undone_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

-- Proof photos, stamped with time, packer, AWB and weight. The object is private: served through a presigned URL.
CREATE TABLE public.pack_photos (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    session_id uuid,
    order_id uuid NOT NULL,
    package_id uuid,
    kind text DEFAULT 'proof'::text NOT NULL,
    s3_key text NOT NULL,
    taken_by uuid,
    taken_by_name text,
    awb_number text,
    weight_grams integer,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
