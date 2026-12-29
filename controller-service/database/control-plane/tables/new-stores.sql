-- "New stores" of the controller's marketing (controller-service lib/marketing/new-stores): the counts of each India
-- calendar day, kept at 20:00 and filled up until closed_at, then left as they are. Counts and costs only, no names.
CREATE TABLE IF NOT EXISTS public.new_store_days (
    day          date NOT NULL,
    numbers      jsonb NOT NULL,
    kept_at      timestamp with time zone NOT NULL DEFAULT now(),
    closed_at    timestamp with time zone,
    sent_at      timestamp with time zone
);
-- One row: the goal staff typed in ({from, until, least, planned, best, marks}) and who gets the evening mail.
CREATE TABLE IF NOT EXISTS public.new_store_settings (
    id           smallint DEFAULT 1 NOT NULL,
    goal         jsonb,
    mail_on      boolean NOT NULL DEFAULT false,
    mail_to      uuid[] NOT NULL DEFAULT '{}'::uuid[],
    updated_by   uuid,
    updated_at   timestamp with time zone NOT NULL DEFAULT now()
);
