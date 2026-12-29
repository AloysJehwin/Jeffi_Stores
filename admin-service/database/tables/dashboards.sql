-- admin-service: tables. Load order comes from infra/scripts/db-files.mjs.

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
-- or with named admins (analytics_dashboard_shares). With an area_key, a named board of that page
-- area's cards instead (components/admin/widgets/boards.ts).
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
    area_key character varying(96),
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

--
-- Who asked to be told when a board's card crosses a limit ("Tell me" is each person's own, kept from
-- the session that switched it on; lib/dashboards/store.ts). rule: what the rule says, e.g. lt:10.
--

CREATE TABLE public.analytics_dashboard_watchers (
    dashboard_id uuid NOT NULL,
    card_id character varying(40) NOT NULL,
    rule character varying(48) NOT NULL,
    admin_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

--
-- Which limits of a card's rules stand crossed, so a message goes out once per crossing
-- (lib/dashboards/alerts.ts). card_key: where the card is, its id and what the rule says.
--

CREATE TABLE public.admin_card_alert_states (
    admin_id uuid NOT NULL,
    card_key character varying(200) NOT NULL,
    crossed boolean NOT NULL,
    value numeric,
    checked_at timestamp with time zone DEFAULT now() NOT NULL
);
