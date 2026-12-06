-- admin-service: tables. Load order comes from scripts/db-files.mjs.
-- Store content in the store's other languages (docs/plans/DYNAMIC_CONTENT_I18N.md). The source text stays in its own
-- table; what can be translated is the registry in packages/store-core/src/lib/i18n/content/registry.ts.


--
-- Name: content_translations; Type: TABLE; Schema: public; Owner: -
-- One row per entity, field and language. Rows with status 'pending' are the translation queue. source_hash is the
-- sha256 of the source text `text` was made from; a human row is never overwritten by a machine, only marked stale.
--

CREATE TABLE public.content_translations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    entity character varying(40) NOT NULL,
    entity_id character varying(100) NOT NULL,
    field character varying(60) NOT NULL,
    locale character varying(10) NOT NULL,
    text text,
    source_hash character varying(64),
    origin character varying(10) DEFAULT 'machine'::character varying NOT NULL,
    status character varying(10) DEFAULT 'pending'::character varying NOT NULL,
    queued_at timestamp with time zone DEFAULT now() NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    locked_until timestamp with time zone,
    last_error text,
    model character varying(120),
    translated_at timestamp with time zone,
    translated_by uuid,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);
