--
-- Merchant referral programme. owner_referral_codes: the short code an owner shares (?ref=<code>), created on first
-- use. owner_referrals: one row per new owner who arrived through a ?ref= link (a code, a store or Showcase slug, or
-- the flagship); referrer_owner_id is NULL when the link names nobody. When the referred owner's first paid charge
-- lands both sides get wallet credit once (status pending -> rewarded; void when there is no referrer to reward).
--
CREATE TABLE IF NOT EXISTS public.owner_referral_codes (
    owner_id    uuid NOT NULL,
    code        character varying(32) NOT NULL,
    created_at  timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.owner_referrals (
    referred_owner_id    uuid NOT NULL,
    referrer_owner_id    uuid,
    ref                  character varying(64) NOT NULL,        -- the raw ?ref= value
    source               character varying(12) NOT NULL,        -- code | store | showcase | flagship (unknown refs count as flagship)
    status               character varying(12) NOT NULL DEFAULT 'pending', -- pending | rewarded | void
    referrer_reward_inr  numeric(12,2),
    referee_reward_inr   numeric(12,2),
    note                 text,                                  -- why it is still pending or void
    rewarded_at          timestamp with time zone,
    created_at           timestamp with time zone NOT NULL DEFAULT now()
);
