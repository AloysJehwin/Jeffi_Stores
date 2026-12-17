-- onboarding_reminders: the "finish setting up your store" emails sent to owners who stopped part-way through
-- onboarding (controller lib/onboarding-reminders). One row per owner and reminder number (1 or 2), so the cap of two
-- holds for good; draft_updated_at is the draft's updated_at the reminder was based on (a later one means the owner
-- came back and the clock restarted). token keys the open pixel, the click link and the unsubscribe link in the mail
-- (/api/ecom/m/<o|c|u>/<token>); opened_at, clicked_at and unsubscribed_at are set by those links.
--
CREATE TABLE IF NOT EXISTS public.onboarding_reminders (
    id                uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    owner_id          uuid NOT NULL,
    reminder_number   smallint NOT NULL,
    draft_updated_at  timestamp with time zone NOT NULL,
    token             character varying(40) NOT NULL,
    sent_at           timestamp with time zone NOT NULL DEFAULT now(),
    opened_at         timestamp with time zone,
    clicked_at        timestamp with time zone,
    unsubscribed_at   timestamp with time zone
);
