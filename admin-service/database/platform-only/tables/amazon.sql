-- admin-service: platform-only tables (flagship DB only, never a store tenant's). Load order comes from infra/scripts/db-files.mjs.

--
-- Name: amazon_notification_subscriptions; Type: TABLE; Schema: public; Owner: -
-- Which store an Amazon seller account belongs to, for order-change notifications that arrive on the
-- platform's one queue. The flagship is the all-zero tenant id. Read and written through the flagship pool.
--

CREATE TABLE public.amazon_notification_subscriptions (
    tenant_id uuid NOT NULL,
    seller_id text NOT NULL,
    destination_id text NOT NULL,
    subscription_id text NOT NULL,
    queue_arn text NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);
