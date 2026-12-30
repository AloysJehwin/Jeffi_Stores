-- Dev credentials handed to a developer's terminal (controller-service/src/lib/team-access/dev-credentials).
-- Names and sign-ins only: no credential value is ever stored here. infra/docs/TEAM_DEV_CREDENTIALS.md.

-- A `team-env login` waiting for the member to approve it (10 minutes).
CREATE TABLE IF NOT EXISTS public.team_dev_logins (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    device_code_hash text NOT NULL,
    user_code text NOT NULL,
    public_key text NOT NULL,
    machine text NOT NULL,
    os text,
    ip_address text,
    status text DEFAULT 'pending' NOT NULL,
    approved_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone NOT NULL
);

-- A signed-in terminal. The token only works together with the Ed25519 key it was issued to.
CREATE TABLE IF NOT EXISTS public.team_dev_tokens (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    token_hash text NOT NULL,
    public_key text NOT NULL,
    machine text NOT NULL,
    os text,
    ip_address text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    max_expires_at timestamp with time zone NOT NULL,
    last_used_at timestamp with time zone,
    revoked_at timestamp with time zone,
    revoked_reason text
);

-- What the controller knows about a credential name. brokered = its value was added here and lives at
-- jeffi/dev/<set>/<name>; otherwise the value comes from the set's own secret and only the roles are set here.
CREATE TABLE IF NOT EXISTS public.team_dev_credentials (
    set_name text NOT NULL,
    name text NOT NULL,
    brokered boolean DEFAULT false NOT NULL,
    roles jsonb,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by uuid,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

-- Who last received each name.
CREATE TABLE IF NOT EXISTS public.team_dev_credential_use (
    set_name text NOT NULL,
    name text NOT NULL,
    last_user_id uuid,
    last_machine text,
    last_used_at timestamp with time zone DEFAULT now() NOT NULL
);
