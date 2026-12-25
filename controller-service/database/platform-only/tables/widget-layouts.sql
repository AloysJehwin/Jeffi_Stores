-- controller-service: adjustable cards of the staff console (controller.<root>) and the owner portal (ecom.<root>).
-- A page area's layout per person; actor_id NULL is the default for everyone of that kind. Same shape as the store
-- admin's admin_widget_layouts. actor_id is a controller_users id (staff) or an owners id (owner, one set across all
-- their stores), so no foreign key. Platform-only.

CREATE TABLE IF NOT EXISTS public.console_widget_layouts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    area_key character varying(96) NOT NULL,
    actor_kind text NOT NULL,
    actor_id uuid,
    layout jsonb NOT NULL,
    updated_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);
