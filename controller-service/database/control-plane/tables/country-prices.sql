--
-- Store plans abroad in the country's own currency (infra/shared/pricing/src/country-prices.ts, lib/region/country-prices.ts).
-- One row per version of a country's prices: the newest confirmed one is in force for new subscriptions, and a confirmed
-- row never changes, so the rows are the history. At most one draft (confirmed_at null) per country.
--
CREATE TABLE IF NOT EXISTS public.country_price_sets (
    id           uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    country      character varying(2) NOT NULL,
    currency     character varying(3) NOT NULL,
    fx_per_inr   numeric(18,8) NOT NULL,                -- units of currency per rupee on fx_as_of
    fx_as_of     date NOT NULL,
    fx_source    character varying(64),
    factor       numeric(6,3) NOT NULL DEFAULT 1,       -- times the converted Indian price
    rounding     character varying(8) NOT NULL DEFAULT 'whole',
    plan_prices  jsonb NOT NULL DEFAULT '{}'::jsonb,    -- own monthly prices: {plan slug: {size: price}}
    item_prices  jsonb NOT NULL DEFAULT '{}'::jsonb,    -- own prices of single items: {item id: price}, a Showcase month or one use
    note         text,
    created_by   character varying(255),
    created_at   timestamp with time zone NOT NULL DEFAULT now(),
    updated_at   timestamp with time zone NOT NULL DEFAULT now(),
    confirmed_by character varying(255),
    confirmed_at timestamp with time zone
);

--
-- The version of its country's prices a store pays: fixed when it subscribes, moved only by staff.
--
CREATE TABLE IF NOT EXISTS public.tenant_price_sets (
    tenant_id uuid NOT NULL,
    set_id    uuid NOT NULL,
    fixed_at  timestamp with time zone NOT NULL DEFAULT now(),
    fixed_by  character varying(255)
);
