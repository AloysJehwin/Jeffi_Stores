--
-- provider_registry: the platform's providers per kind (ai, courier, sms, whatsapp), edited at controller Providers ›
-- Registry (infra/docs/PROVIDER_REGISTRY.md). A builtin row names a provider coded in the platform: the row only switches it,
-- orders it (priority, lower first) and, for AI, adds models. Any other row is a custom provider on a generic adapter.
-- credentials maps a credential field to the env var holding it (PROVIDER_* for a custom provider); no value is ever
-- stored here. Read by the AI gateway (ai-gateway-service/gateway/src/registry.ts) and store-core (lib/providers/registry.ts).
--
CREATE TABLE IF NOT EXISTS public.provider_registry (
    id                uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    kind              character varying(16) NOT NULL,                  -- ai | courier | sms | whatsapp
    slug              character varying(32) NOT NULL,                  -- routing settings, prices and responses use it
    label             character varying(80) NOT NULL,
    adapter           character varying(32) NOT NULL,                  -- builtin | openai_compatible | anthropic | gemini | generic_http
    base_url          text,
    config            jsonb NOT NULL DEFAULT '{}'::jsonb,              -- non-secret adapter settings (headers, field mapping)
    credentials       jsonb NOT NULL DEFAULT '{}'::jsonb,              -- field -> env var name
    enabled           boolean NOT NULL DEFAULT true,
    priority          integer NOT NULL DEFAULT 100,
    builtin           boolean NOT NULL DEFAULT false,
    health_status     character varying(16),                           -- ok | failed: the last test
    health_detail     text,
    health_checked_at timestamp with time zone,
    updated_by        character varying(255),
    created_at        timestamp with time zone NOT NULL DEFAULT now(),
    updated_at        timestamp with time zone NOT NULL DEFAULT now()
);

-- provider_registry_models: an AI provider's models and what each serves. Prices stay in ai_price_list (provider = slug).
CREATE TABLE IF NOT EXISTS public.provider_registry_models (
    id            uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    provider_id   uuid NOT NULL,
    model_id      character varying(128) NOT NULL,
    label         character varying(128),
    capabilities  text[] NOT NULL DEFAULT '{}'::text[],               -- text | vision | image | video | stt | tts | embed
    default_for   text[] NOT NULL DEFAULT '{}'::text[],               -- capabilities this model is the provider's default for
    enabled       boolean NOT NULL DEFAULT true,
    sort          integer NOT NULL DEFAULT 0,
    config        jsonb NOT NULL DEFAULT '{}'::jsonb,                  -- e.g. {"dimensions": 768}
    created_at    timestamp with time zone NOT NULL DEFAULT now(),
    updated_at    timestamp with time zone NOT NULL DEFAULT now()
);
