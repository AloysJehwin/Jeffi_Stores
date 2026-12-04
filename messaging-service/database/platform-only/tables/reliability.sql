-- messaging-service: send dedupe keys, retry queue and dead letters (platform-only, beside messages).

CREATE TABLE IF NOT EXISTS public.message_dispatch (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    tenant_id uuid NOT NULL,
    dedupe_key character varying(200) NOT NULL,
    status character varying(12) DEFAULT 'sending'::character varying NOT NULL,
    owner uuid NOT NULL,
    message_id uuid,
    attempts integer DEFAULT 1 NOT NULL,
    provider_called_at timestamp with time zone,
    next_attempt_at timestamp with time zone,
    locked_until timestamp with time zone,
    job jsonb,
    last_error text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);
