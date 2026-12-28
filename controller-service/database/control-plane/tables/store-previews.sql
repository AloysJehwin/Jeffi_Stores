-- Store previews (controller-service/src/lib/store-preview): a shop's name, colours and a few products in a ready-made
-- design, on a link nobody can guess, before the shop signs up. No phone number and no mail address in here.
-- A removed one keeps only its source and source_ref, so it is never made again.
CREATE TABLE IF NOT EXISTS public.store_previews (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    token text NOT NULL,
    name text NOT NULL,
    trade text NOT NULL,
    city text,
    country text NOT NULL,
    language text NOT NULL,
    look jsonb NOT NULL,
    catalog jsonb NOT NULL,
    own_products integer NOT NULL DEFAULT 0,
    revision integer NOT NULL DEFAULT 1,
    source text,
    source_ref text,
    filled_at timestamp with time zone,
    opened integer NOT NULL DEFAULT 0,
    first_opened_at timestamp with time zone,
    last_opened_at timestamp with time zone,
    taken_by uuid,
    taken_at timestamp with time zone,
    removed_at timestamp with time zone,
    expires_at timestamp with time zone NOT NULL,
    created_by text,
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    updated_at timestamp with time zone NOT NULL DEFAULT now()
);
