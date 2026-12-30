--
-- The Multilingual add-on's translated pages (showcase-service, infra/shared/store-core lib/showcase/multilingual*.ts):
-- one row per site and language holding the site's translatable texts for the content hash they were made from, and
-- the AI spend per site and month that caps how often they are made. Written by the showcase through the AI gateway.
--
CREATE TABLE IF NOT EXISTS public.showcase_translations (
    site_id       uuid NOT NULL,                                  -- showcase_sites.id
    locale        character varying(12) NOT NULL,                 -- a @jeffi/i18n locale
    content_hash  character varying(64) NOT NULL,                 -- of the site's texts when translated; a change re-translates
    strings       jsonb NOT NULL DEFAULT '{}'::jsonb,             -- {field key: translated text}
    model         character varying(64),
    created_at    timestamp with time zone NOT NULL DEFAULT now(),
    updated_at    timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.showcase_translation_usage (
    site_id       uuid NOT NULL,
    month         date NOT NULL,                                  -- first day of the month (UTC)
    spent_inr     numeric(10,4) NOT NULL DEFAULT 0,               -- what the platform paid the AI gateway
    calls         integer NOT NULL DEFAULT 0,
    updated_at    timestamp with time zone NOT NULL DEFAULT now()
);
