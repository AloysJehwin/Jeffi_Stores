-- admin-service: tables. Load order comes from infra/scripts/db-files.mjs.

--
-- Status updates of a shipment sent outside our couriers (orders.shipping_provider = 'manual'): typed by the
-- merchant or written by a tracking aggregator. The latest by happened_at drives orders.shipment_status.
-- An exception (a customs hold, a refused parcel) keeps the last status and sets needs_attention, a mark staff see.
--

CREATE TABLE public.order_tracking_updates (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    order_id uuid NOT NULL,
    status text NOT NULL,
    location text,
    note text,
    happened_at timestamp with time zone NOT NULL,
    source text DEFAULT 'merchant'::text NOT NULL,
    external_id text,
    created_by_admin_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    needs_attention boolean DEFAULT false NOT NULL
);

--
-- A tracking aggregator's tracker (Ship24, on the store's own key) for an own-carrier shipment: one per order, for its
-- current number. state says whether automatic updates are on and, when not, why (reason: the aggregator's code).
--

CREATE TABLE public.order_trackers (
    order_id uuid NOT NULL,
    provider text DEFAULT 'ship24'::text NOT NULL,
    tracking_number text NOT NULL,
    tracker_id text,
    state text NOT NULL,
    reason text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);
