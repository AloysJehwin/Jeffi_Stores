-- admin-service: tables. Load order comes from infra/scripts/db-files.mjs.
-- Store content in the store's other languages (infra/docs/plans/DYNAMIC_CONTENT_I18N.md). The source text stays in its own
-- table; what can be translated is the registry in infra/shared/store-core/src/lib/i18n/content/registry.ts.


--
-- Name: content_translations; Type: TABLE; Schema: public; Owner: -
-- One row per entity, field and language. Rows with status 'pending' are the translation queue: someone asked for
-- them, with the engine they chose ('free' machine translation or 'ai'). source_hash is the sha256 of the source text
-- `text` was made from; a row whose source changed is marked stale, and a human row is never overwritten by a machine.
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
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    engine character varying(10)
);


--
-- Name: catalog_terms; Type: TABLE; Schema: public; Owner: -
-- Attribute, spec and variant option names and values (material, finish, "Thread Size", "Large"), one row per distinct
-- text, so each is translated once for the whole catalog. id is the text in lower case with single spaces. Harvested
-- from live products by the content_translation job (catalog-terms.ts); codes and numbers are left out.
--

CREATE TABLE public.catalog_terms (
    id character varying(100) NOT NULL,
    text character varying(255) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    seen_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: content_slugs; Type: TABLE; Schema: public; Owner: -
-- A product's, category's or brand's URL slug in one of the store's other languages, made from its translated name.
-- Old slugs stay (is_current false) so their links redirect to the current one. name_hash is the sha256 of the name it
-- was made from.
--

CREATE TABLE public.content_slugs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    entity character varying(40) NOT NULL,
    entity_id character varying(100) NOT NULL,
    locale character varying(10) NOT NULL,
    slug character varying(200) NOT NULL,
    name_hash character varying(64),
    is_current boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: text_translations; Type: TABLE; Schema: public; Owner: -
-- On-demand translations of text one person wrote to another (RFQ notes and messages, quotation notes), keyed by the
-- sha256 of the source and the language. Not store content: nothing sweeps or queues these.
--

CREATE TABLE public.text_translations (
    source_hash character varying(64) NOT NULL,
    locale character varying(10) NOT NULL,
    text text NOT NULL,
    model character varying(120),
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
