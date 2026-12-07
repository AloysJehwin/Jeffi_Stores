-- WP4.1: named HTTP auth for http.request. A connection holds the auth kind, the NAMES of the WORKFLOW_SECRET_* values it
-- uses (secret_names, in the kind's slot order) and non-secret settings (base URL, header name, token URL...). No secret
-- value is ever stored here; the values live only in the platform secret stores (workflows/connections.ts).
CREATE TABLE IF NOT EXISTS public.workflow_connections (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    name text NOT NULL,
    kind text NOT NULL,                                -- header | bearer | basic | query | hmac | oauth2_client_credentials | google_service_account | google_oauth_refresh
    secret_names text[] NOT NULL DEFAULT '{}',
    settings jsonb NOT NULL DEFAULT '{}',
    created_by text,
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    updated_at timestamp with time zone NOT NULL DEFAULT now()
);
