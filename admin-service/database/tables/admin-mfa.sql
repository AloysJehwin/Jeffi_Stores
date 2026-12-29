-- admin-service: tables. Load order comes from infra/scripts/db-files.mjs.
-- Admin sign-in factors: passkeys, each admin's chosen order and how each session signed in. The sign-in policy is
-- the platform's (platform-only/tables/auth-policy.sql).
-- TOTP stays on admins (mfa_secret_enc) and recovery codes in admin_mfa_recovery_codes.


--
-- Name: admin_passkeys; Type: TABLE; Schema: public; Owner: -
-- An admin's WebAuthn credentials (platform passkeys and security keys). public_key is the COSE key; rp_id is
-- the relying party the credential was made for (the platform root, or a store's own admin host).
--

CREATE TABLE public.admin_passkeys (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    admin_id uuid NOT NULL,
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


--
-- Name: admin_mfa_preferences; Type: TABLE; Schema: public; Owner: -
-- The second factors an admin turned on, in order: the first is asked at sign-in, the rest are fallbacks.
--

CREATE TABLE public.admin_mfa_preferences (
    admin_id uuid NOT NULL,
    methods jsonb DEFAULT '[]'::jsonb NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);



--
-- Name: admin_session_auth; Type: TABLE; Schema: public; Owner: -
-- How an admin session was signed in (surface, methods) and its last step-up. Kept apart from auth_sessions so
-- the session hot path never depends on it.
--

CREATE TABLE public.admin_session_auth (
    session_id uuid NOT NULL,
    admin_id uuid NOT NULL,
    surface character varying(16) DEFAULT 'admin'::character varying NOT NULL,
    methods jsonb DEFAULT '[]'::jsonb NOT NULL,
    step_up_at timestamp with time zone,
    step_up_method character varying(16),
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
