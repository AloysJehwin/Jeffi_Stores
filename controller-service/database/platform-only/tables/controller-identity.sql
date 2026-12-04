-- controller-service: the controller's own identity (controller.<root>). Apart from the store admins: no row here points
-- at admins, users or any tenant. Platform-only: the flagship DB, never a store tenant's.

CREATE TABLE IF NOT EXISTS public.controller_users (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    email text NOT NULL,
    name text,
    github_login text,
    role text NOT NULL,
    -- Custom scopes (a JSON array from the controller scope catalog); NULL = the role's preset. Administrators ignore it.
    scopes jsonb,
    status text DEFAULT 'invited' NOT NULL,
    invited_by uuid,
    invited_at timestamp with time zone DEFAULT now() NOT NULL,
    invite_token_hash text,
    invite_expires_at timestamp with time zone,
    access_expires_at timestamp with time zone,
    email_verified_at timestamp with time zone,
    totp_secret_enc text,
    totp_enrolled_at timestamp with time zone,
    totp_step_at timestamp with time zone,
    recovery_codes_at timestamp with time zone,
    terms_accepted_at timestamp with time zone,
    onboarded_at timestamp with time zone,
    last_sign_in_at timestamp with time zone,
    suspended_at timestamp with time zone,
    removed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    preferred_locale character varying(10)
);

-- A role's preset as an administrator edited it (a JSON array from the controller scope catalog). No row = the built-in
-- preset in roles.ts. Members without custom scopes follow it.
CREATE TABLE IF NOT EXISTS public.controller_role_scopes (
    role text NOT NULL,
    scopes jsonb NOT NULL,
    updated_by uuid,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS public.controller_passkeys (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    credential_id text NOT NULL,
    public_key bytea NOT NULL,
    counter bigint DEFAULT 0 NOT NULL,
    transports jsonb DEFAULT '[]'::jsonb NOT NULL,
    device_type character varying(16),
    backed_up boolean DEFAULT false NOT NULL,
    aaguid character varying(64),
    rp_id character varying(255) NOT NULL,
    name character varying(80) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    last_used_at timestamp with time zone
);

CREATE TABLE IF NOT EXISTS public.controller_recovery_codes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    code_hash text NOT NULL,
    used_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

-- The cookie (controller_sid, host-only) carries a random token; only its SHA-256 is stored.
CREATE TABLE IF NOT EXISTS public.controller_sessions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    token_hash text NOT NULL,
    methods jsonb DEFAULT '[]'::jsonb NOT NULL,
    step_up_at timestamp with time zone,
    step_up_method text,
    cert_cn text,
    cert_serial text,
    user_agent text,
    ip_address text,
    accept_lang text,
    ua_platform text,
    ip_net text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    last_seen_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    revoked_at timestamp with time zone,
    revoke_reason text
);

-- A member's client certificate (mTLS, OU=Controller). Serial is normalised lowercase hex without leading zeros; the .p12
-- itself lives encrypted in portal_certs (control plane) until the member downloads it once.
CREATE TABLE IF NOT EXISTS public.controller_certificates (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    serial text NOT NULL,
    common_name text NOT NULL,
    issued_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    revoked_at timestamp with time zone,
    revoked_by uuid,
    revoke_reason text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS public.controller_audit_log (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    actor_id uuid,
    actor_email text,
    action text NOT NULL,
    entity_type text NOT NULL,
    entity_id text,
    summary text NOT NULL,
    metadata jsonb DEFAULT '{}'::jsonb NOT NULL,
    ip_address text,
    user_agent text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

-- Cloud access given to a controller member through a connector (AWS, Azure, GitHub, Tailscale).
CREATE TABLE IF NOT EXISTS public.access_grants (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    connector text NOT NULL,
    target text NOT NULL,
    state text DEFAULT 'requested' NOT NULL,
    reason text,
    expires_at timestamp with time zone,
    requested_by uuid,
    approved_by uuid,
    revoked_by uuid,
    approved_at timestamp with time zone,
    activated_at timestamp with time zone,
    revoked_at timestamp with time zone,
    external_ref jsonb DEFAULT '{}'::jsonb NOT NULL,
    error text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    -- manual = asked for and approved one by one; role = given by the role's access (team-access/provisioning)
    origin text DEFAULT 'manual' NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    last_attempt_at timestamp with time zone,
    next_attempt_at timestamp with time zone
);
