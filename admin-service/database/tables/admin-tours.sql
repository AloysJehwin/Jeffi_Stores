-- admin-service: tables. Load order comes from infra/scripts/db-files.mjs.

--
-- Page tours (lib/admin/tours): which guided tours each admin has finished or dismissed, and at which version.
-- tour_id '*' with status 'dismissed' = this admin turned automatic tours off.
--

CREATE TABLE public.admin_tour_progress (
    admin_id uuid NOT NULL,
    tour_id character varying(64) NOT NULL,
    version smallint DEFAULT 1 NOT NULL,
    status character varying(16) NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);
