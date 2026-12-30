-- admin-service: platform-only tables (flagship DB only). Load order comes from infra/scripts/db-files.mjs.

--
-- Name: admin_auth_policy; Type: TABLE; Schema: public; Owner: -
-- The admin sign-in policy, set in the controller: the 'admin' row is what every store's admin panel follows (read
-- through the control-plane pool). 'controller' is unused: the controller's own sign-in rules are fixed.
--

CREATE TABLE public.admin_auth_policy (
    surface character varying(16) NOT NULL,
    allowed_methods jsonb DEFAULT '["passkey", "totp", "phone", "email_otp"]'::jsonb NOT NULL,
    require_passkey_roles jsonb DEFAULT '[]'::jsonb NOT NULL,
    min_factors smallint DEFAULT 1 NOT NULL,
    passkey_two_factor boolean DEFAULT true NOT NULL,
    step_up jsonb DEFAULT '[]'::jsonb NOT NULL,
    step_up_minutes smallint DEFAULT 10 NOT NULL,
    updated_by uuid,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

