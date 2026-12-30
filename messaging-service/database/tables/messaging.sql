-- messaging-service: tables. Load order comes from infra/scripts/db-files.mjs.

-- Messaging templates library (per-tenant).
-- Three-level identity: template_family (logical) → template (per channel) → template_variant (per locale) → template_version (snapshot history).
-- Plus: template_asset, template_variable, brand_theme (branding merged at render), sms_dlt / sms_dlt_template (India DLT).
-- Loaded into the flagship and every store tenant's DB. The send log, short links, bulk jobs, pricing and the
-- platform/public-API catalogues are flagship-only: platform-only/tables/messaging.sql.

CREATE TABLE IF NOT EXISTS public.template_family (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    tenant_id uuid NOT NULL,
    space character varying(16) DEFAULT 'store'::character varying NOT NULL,
    slug character varying(80) NOT NULL,
    name character varying(120) NOT NULL,
    category character varying(32),
    description text,
    tags text[] NOT NULL DEFAULT '{}',
    flagship_only boolean NOT NULL DEFAULT false, -- under the flagship (nil tenant): its own template, not a standard
    created_by uuid,
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.template (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    family_id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    channel character varying(16) NOT NULL,
    current_variant_id uuid,
    status character varying(16) NOT NULL DEFAULT 'draft',
    -- Read on the flagship's standards only. published: every store lists and sends it. withdrawn: no store lists it, what
    -- already sends it goes on. private: the controller's own, no store ever had it.
    stores character varying(16) NOT NULL DEFAULT 'published',
    published_at timestamp with time zone, -- when the controller first gave it to the stores; NULL: they had it from the start
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.template_variant (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    template_id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    locale character varying(10) NOT NULL DEFAULT 'en',
    current_version_id uuid,
    provider_ref character varying(80),
    -- Previous provider_ref kept at retirement so a bad Meta approval can be rolled back in one click
    -- (Phase 0 WhatsApp body normalisation). Nullable; set when provider_ref is replaced.
    deprecated_provider_ref text,
    meta_category character varying(16),
    media_type character varying(16),
    approval_status character varying(20) NOT NULL DEFAULT 'unsubmitted',
    approval_raw_status character varying(40),
    approval_reason text,
    approval_submitted_at timestamp with time zone,
    approval_approved_at timestamp with time zone,
    approval_checked_at timestamp with time zone,
    -- The same set for AWS End User Messaging: provider_ref/approval_* above are Twilio's, these are AWS's, so the
    -- WhatsApp provider can be switched without stranding a template. aws_ref is `aws:<name>:<lang>` (+ slots).
    aws_ref character varying(80),
    aws_approval_status character varying(20) NOT NULL DEFAULT 'unsubmitted',
    aws_approval_raw_status character varying(40),
    aws_approval_reason text,
    aws_approval_submitted_at timestamp with time zone,
    aws_approval_approved_at timestamp with time zone,
    aws_approval_checked_at timestamp with time zone,
    -- Jeffi's review of an API customer's template (separate from Meta's approval_status above).
    review_status character varying(16) NOT NULL DEFAULT 'approved',
    approved_version_id uuid,
    review_note text,
    reviewed_at timestamp with time zone,
    reviewed_by character varying(200),
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.template_version (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    variant_id uuid NOT NULL,
    version integer NOT NULL,
    subject character varying(200),
    preheader character varying(200),
    body text NOT NULL,
    blocks jsonb,
    blocks_format character varying(16),
    variables text[] NOT NULL DEFAULT '{}',
    provider_ref character varying(80),
    aws_ref character varying(80), -- the ref this version was submitted under on AWS (provider_ref = Twilio's)
    layout character varying(16) DEFAULT 'store'::character varying NOT NULL,
    note text,
    created_by uuid,
    created_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.template_asset (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    tenant_id uuid NOT NULL,
    variant_id uuid,
    kind character varying(16) NOT NULL,
    s3_key text NOT NULL,
    cdn_url text NOT NULL,
    mime character varying(80) NOT NULL,
    bytes bigint NOT NULL,
    width integer,
    height integer,
    checksum character varying(80),
    is_approval_sample boolean NOT NULL DEFAULT false,
    created_by uuid,
    created_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.template_variable (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    tenant_id uuid NOT NULL,
    key character varying(64) NOT NULL,
    label character varying(120) NOT NULL,
    description text,
    sample_value text,
    source character varying(16) NOT NULL DEFAULT 'system'
);

CREATE TABLE IF NOT EXISTS public.brand_theme (
    tenant_id uuid NOT NULL,
    logo_url text,
    primary_color character varying(16),
    accent_color character varying(16),
    font_stack text,
    footer_html text,
    address_html text,
    updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.sms_dlt (
    tenant_id uuid NOT NULL,
    entity_id character varying(40),
    default_header character varying(16),
    provider character varying(16) NOT NULL,
    verified boolean NOT NULL DEFAULT false,
    updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.sms_dlt_template (
    variant_id uuid NOT NULL,
    dlt_template_id character varying(40) NOT NULL,
    dlt_header character varying(16) NOT NULL,
    dlt_route character varying(16) NOT NULL,
    dlt_approval_status character varying(16) NOT NULL DEFAULT 'pending',
    dlt_notes text
);

--
-- wa_meta_templates: the store's WhatsApp templates on its OWN WhatsApp Business Account, for a number connected
-- straight to the Meta Cloud API (Settings > WhatsApp). One row per catalog slug and locale, submitted by
-- src/wa-meta.ts; ref is what sends use (meta:<name>:<lang>[|h=<slot>:<kind>][|b=<slot>@<i>]), live once approved.
-- Status changes arrive on the Meta webhook (message_template_status_update) and the periodic sync.
--
CREATE TABLE IF NOT EXISTS public.wa_meta_templates (
    slug character varying(120) NOT NULL,
    locale character varying(10) DEFAULT 'en'::character varying NOT NULL,
    meta_name character varying(512) NOT NULL,
    ref character varying(200),
    category character varying(16),
    status character varying(16) DEFAULT 'pending'::character varying NOT NULL,
    meta_template_id character varying(64),
    reason text,
    body text,
    submitted_at timestamp with time zone,
    checked_at timestamp with time zone,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

--
-- wa_meta_template_queue: library templates (seed/library) the store added, waiting for its own WhatsApp Business
-- Account. The Meta sync (src/wa-meta.ts submitLibraryQueue) submits them inside Meta's hourly limit and the account's
-- template cap; a row leaves once its wa_meta_templates row is past 'failed'. held: why it is waiting (account_full).
--
CREATE TABLE IF NOT EXISTS public.wa_meta_template_queue (
    slug character varying(120) NOT NULL,
    locale character varying(10) DEFAULT 'en'::character varying NOT NULL,
    queued_at timestamp with time zone DEFAULT now() NOT NULL,
    held character varying(40)
);
