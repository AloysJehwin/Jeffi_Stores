-- platform_automations: on/off switches for the platform's own automatic jobs (shown under Marketing > Campaigns >
-- Automatic). One row per automation key, e.g. onboarding_reminders; no row means on. message_pause is no job but the
-- days between two automatic messages to one person.
CREATE TABLE IF NOT EXISTS public.platform_automations (
    key         character varying(48) NOT NULL,
    enabled     boolean NOT NULL DEFAULT true,
    days        smallint,                                  -- message_pause only
    updated_by  character varying(255),
    updated_at  timestamp with time zone NOT NULL DEFAULT now()
);
