-- admin-service: every version of every price of a product, its variants and sub-variants: selling price, MRP, discount, cost,
-- subscription, each supplier's list price, discount and buying price, services and sales channels. A selling unit costs its pieces; no order uses a price of its own.
-- Rows are appended by the track_price_versions triggers, whoever changes the price. product_price_history stays beside it:
-- that is the legal "prior price" (rule 4(13)) and holds the "from" price of a product with variants.

CREATE TABLE public.price_versions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    product_id uuid NOT NULL,
    variant_id uuid,
    sub_variant_id uuid,
    kind text NOT NULL,
    -- The supplier, unit ('pack:20'), service, channel or subscription interval it belongs to; '' for the item's own prices.
    scope text DEFAULT ''::text NOT NULL,
    scope_name text,
    -- As stored: with tax for what shoppers pay, percent for discounts. NULL: the price was taken away.
    value numeric(14,4),
    ex_tax numeric(14,4),
    -- NULL: the store's currency.
    currency character varying(3),
    admin_id uuid,
    actor text,
    -- 'history': brought in from older records when this table began.
    source text,
    -- One save changes several prices: they share it.
    change_id bigint DEFAULT txid_current(),
    recorded_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);
