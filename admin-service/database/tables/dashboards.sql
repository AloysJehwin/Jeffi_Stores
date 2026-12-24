-- admin-service: tables. Load order comes from scripts/db-files.mjs.

--
-- Custom dashboards (lib/dashboards). A page area's widget layout per admin; admin_id NULL is the
-- store-wide default an owner published for that area.
--

CREATE TABLE public.admin_widget_layouts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    area_key character varying(96) NOT NULL,
    admin_id uuid,
    layout jsonb NOT NULL,
    updated_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

--
-- Dashboards on the Analytics page: owned by one admin, shared with the whole team (team_access)
-- or with named admins (analytics_dashboard_shares).
--

CREATE TABLE public.analytics_dashboards (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    owner_id uuid NOT NULL,
    name character varying(80) NOT NULL,
    description character varying(280) DEFAULT ''::character varying NOT NULL,
    layout jsonb NOT NULL,
    settings jsonb DEFAULT '{}'::jsonb NOT NULL,
    template_key character varying(48),
    team_access character varying(8) DEFAULT 'none'::character varying NOT NULL,
    updated_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.analytics_dashboard_shares (
    dashboard_id uuid NOT NULL,
    admin_id uuid NOT NULL,
    access character varying(8) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
