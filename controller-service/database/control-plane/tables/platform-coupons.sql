--
-- Coupons of the platform: money off what an owner pays Jeffi for (site design, plan, add-ons) or wallet credit.
-- platform_coupons: made in the console. platform_coupon_claims: an owner took a code, once. platform_coupon_uses: one
-- benefit of a claim on one purchase, held while its payment is open. A shop's own coupons are the store's table.
--
CREATE TABLE IF NOT EXISTS public.platform_coupons (
    id               uuid NOT NULL DEFAULT gen_random_uuid(),
    code             character varying(32) NOT NULL,
    name             character varying(120) NOT NULL,        -- staff only
    note             text,
    benefits         jsonb NOT NULL,                         -- CouponBenefit[] (src/lib/platform-coupons/types.ts)
    status           character varying(12) NOT NULL DEFAULT 'active', -- active | paused | ended
    starts_at        timestamp with time zone,
    ends_at          timestamp with time zone,
    max_claims       integer,                                -- owners, NULL = any number
    use_within_days  integer,                                -- after taking it, NULL = no limit
    audience         character varying(12) NOT NULL DEFAULT 'everyone', -- everyone | new
    region           character varying(12) NOT NULL DEFAULT 'any', -- any | india | abroad
    emails           text[],                                 -- only these owners, NULL = whoever has the code
    offered          boolean NOT NULL DEFAULT false,         -- the portal offers it by itself
    created_by       uuid,
    created_at       timestamp with time zone NOT NULL DEFAULT now(),
    updated_at       timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.platform_coupon_claims (
    id            uuid NOT NULL DEFAULT gen_random_uuid(),
    coupon_id     uuid NOT NULL,
    owner_id      uuid NOT NULL,
    tenant_id     uuid,                                      -- once the owner has a store
    source        character varying(16) NOT NULL,            -- link | your_site | plan | billing | offer | staff
    usable_until  timestamp with time zone,
    claimed_at    timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.platform_coupon_uses (
    id            uuid NOT NULL DEFAULT gen_random_uuid(),
    claim_id      uuid NOT NULL,
    benefit       smallint NOT NULL,                         -- its place in the coupon's benefits
    kind          character varying(16) NOT NULL,            -- design | plan | addon | wallet_credit
    terms         jsonb NOT NULL,                            -- the benefit as it stood when used
    tenant_id     uuid,
    state         character varying(12) NOT NULL DEFAULT 'held', -- held | used | released
    list_inr      numeric(12,2) NOT NULL DEFAULT 0,          -- the price without the coupon, over its months
    discount_inr  numeric(12,2) NOT NULL DEFAULT 0,
    ref           character varying(120),                    -- Razorpay order, billing line or wallet entry
    held_at       timestamp with time zone NOT NULL DEFAULT now(),
    used_at       timestamp with time zone
);
