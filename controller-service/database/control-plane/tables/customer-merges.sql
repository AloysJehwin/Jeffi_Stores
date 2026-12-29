--
-- One customer (the person who signs in, an owners row) found twice and merged in the controller (lib/customers/merge.ts).
-- What moved is listed per table so Undo can move it back; the merged row stays, with owners.merged_into set, so its mail
-- and phone keep signing in (as the main one).
--
CREATE TABLE IF NOT EXISTS public.customer_merges (
    id              uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    main_owner_id   uuid NOT NULL,
    merged_owner_id uuid NOT NULL,
    moved           jsonb NOT NULL DEFAULT '{}'::jsonb,  -- "<table>.<column>": keys of the rows that moved to the main one
    removed         jsonb NOT NULL DEFAULT '[]'::jsonb,  -- owner_tenants rows dropped because the main one had the business too
    before          jsonb NOT NULL DEFAULT '{}'::jsonb,  -- the main one's name and phone, a bank row's business, as they were
    summary         jsonb NOT NULL DEFAULT '{}'::jsonb,  -- the counts the preview showed
    merged_by       character varying(255),
    created_at      timestamp with time zone NOT NULL DEFAULT now(),
    undone_at       timestamp with time zone,
    undone_by       character varying(255)
);
