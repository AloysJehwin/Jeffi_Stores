-- public-api-service: platform-only tables (flagship DB only). Idempotency-Key results, kept 24 h.

CREATE TABLE public.public_api_idempotency (
    scope character varying(80) NOT NULL,
    idem_key character varying(255) NOT NULL,
    request_hash character(64) NOT NULL,
    status character varying(12) DEFAULT 'in_progress'::character varying NOT NULL,
    owner uuid NOT NULL,
    response_status integer,
    response_body text,
    content_type character varying(120),
    locked_until timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone NOT NULL
);
