-- document-service: tables. Load order comes from infra/scripts/db-files.mjs.

--
-- A purchase order's shipments from its supplier: typed by the supplier on the order's page (the link in its mail) or by
-- staff. Several per order until every line is sent; each can be corrected until the store has received it. status is
-- the parcel's progress (the orders' shipment statuses), the latest event of po_shipment_events by time.
-- mode: courier (a parcel service), transporter (road freight with an LR) or own_vehicle (the supplier's own).
-- tracker_*: the store's own Ship24 tracker for its number, when the store connected Ship24.
--

CREATE TABLE public.po_shipments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    po_id uuid NOT NULL,
    seq integer NOT NULL,
    mode text DEFAULT 'courier'::text NOT NULL,
    carrier_name text,
    tracking_number text,
    tracking_url text,
    vehicle_number text,
    driver_name text,
    driver_phone text,
    eway_bill_no character varying(20),
    dispatched_on date,
    expected_on date,
    parcels integer,
    weight_kg numeric(10,3),
    note text,
    status text DEFAULT 'created'::text NOT NULL,
    status_at timestamp with time zone,
    needs_attention boolean DEFAULT false NOT NULL,
    tracker_state text,
    tracker_reason text,
    tracker_id text,
    created_by text DEFAULT 'supplier'::text NOT NULL,
    created_by_admin_id uuid,
    received_at timestamp with time zone,
    grn_id uuid,
    cancelled_at timestamp with time zone,
    late_notified_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

--
-- Which lines of the purchase order go in a shipment, and how many (in the order's purchase unit).
--

CREATE TABLE public.po_shipment_items (
    shipment_id uuid NOT NULL,
    po_item_id uuid NOT NULL,
    quantity numeric(14,3) NOT NULL
);

--
-- Papers of a shipment (invoice, LR, e-way bill), uploaded by the supplier or staff. Kept private in the document
-- store under storage_key; shown only through the order's page and the admin.
--

CREATE TABLE public.po_shipment_documents (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    shipment_id uuid NOT NULL,
    kind text DEFAULT 'other'::text NOT NULL,
    storage_key text NOT NULL,
    file_name text NOT NULL,
    content_type text NOT NULL,
    size_bytes integer NOT NULL,
    uploaded_by text DEFAULT 'supplier'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

--
-- A shipment's timeline and change history: created, edited, status updates (by the supplier, staff or the tracking
-- aggregator, whose event id lands once), received, cancelled, late.
--

CREATE TABLE public.po_shipment_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    shipment_id uuid NOT NULL,
    kind text NOT NULL,
    status text,
    location text,
    note text,
    happened_at timestamp with time zone DEFAULT now() NOT NULL,
    source text NOT NULL,
    external_id text,
    admin_id uuid,
    needs_attention boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
