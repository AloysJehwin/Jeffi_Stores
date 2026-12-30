-- storefront-service: webhook inbox and transactional outbox (infra/docs/plans/infra/ASYNC_RELIABILITY.md).
-- Tenant set: store webhooks and order transactions write them in the store's own database.

CREATE TABLE public.webhook_inbox (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    provider character varying(80) NOT NULL,
    event_id character varying(200) NOT NULL,
    event_type character varying(100),
    payload text,
    status character varying(12) DEFAULT 'processing'::character varying NOT NULL,
    attempts integer DEFAULT 1 NOT NULL,
    locked_until timestamp with time zone,
    last_error text,
    received_at timestamp with time zone DEFAULT now() NOT NULL,
    processed_at timestamp with time zone,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.event_outbox (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    topic character varying(80) NOT NULL,
    aggregate_id character varying(100),
    dedupe_key character varying(200) NOT NULL,
    payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    status character varying(12) DEFAULT 'pending'::character varying NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    next_attempt_at timestamp with time zone DEFAULT now() NOT NULL,
    locked_until timestamp with time zone,
    last_error text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    processed_at timestamp with time zone,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);
