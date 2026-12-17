--
-- Partner programme. CAs, Tally dealers, agencies and creators apply on /partners (partner_applications); an
-- approval creates a partners row that copies the commission rate and months in force that day. A partner's
-- merchants are the owners who signed up through the partner's referral link (owner_referrals.referrer_owner_id =
-- partners.owner_id). Each paid charge of such a merchant inside commission_months of their first payment books one
-- partner_commissions row (accrued); a payout row marks the oldest accrued ones paid. Amounts are in paise.
--
CREATE TABLE IF NOT EXISTS public.partner_applications (
    id            uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    name          character varying(120) NOT NULL,
    email         character varying(254) NOT NULL,        -- lowercased
    phone         character varying(20) NOT NULL,
    firm          character varying(160) NOT NULL,
    partner_type  character varying(12) NOT NULL,         -- ca | dealer | agency | creator | other
    city          character varying(80) NOT NULL,
    state         character varying(80) NOT NULL,
    client_count  integer NOT NULL,                       -- roughly how many businesses they work with
    website       character varying(300),
    message       text,
    status        character varying(12) NOT NULL DEFAULT 'pending', -- pending | approved | rejected
    reviewed_by   character varying(255),                 -- the platform admin who approved or rejected it
    reviewed_at   timestamp with time zone,
    created_at    timestamp with time zone NOT NULL DEFAULT now(),
    updated_at    timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.partners (
    id                  uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    email               character varying(254) NOT NULL,  -- lowercased
    owner_id            uuid,                             -- set when that email's owner exists, or at their next sign-in
    application_id      uuid,
    partner_type        character varying(12) NOT NULL,
    commission_pct      numeric(5,2) NOT NULL,            -- copied from PARTNER_COMMISSION_PCT at approval
    commission_months   smallint NOT NULL,                -- copied from PARTNER_COMMISSION_MONTHS at approval
    status              character varying(12) NOT NULL DEFAULT 'active', -- active | paused
    approved_by         character varying(255),
    created_at          timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.partner_payouts (
    id            uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    partner_id    uuid NOT NULL,
    amount_paise  bigint NOT NULL,
    reference     character varying(120) NOT NULL,        -- bank / UPI reference
    note          text,
    paid_by       character varying(255),
    paid_at       timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.partner_commissions (
    id                 uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    partner_id         uuid NOT NULL,
    charge_id          uuid,                              -- one commission per charge; null once the store is deleted (the row is kept)
    merchant_owner_id  uuid,
    tenant_id          uuid,
    charge_paise       integer NOT NULL,                  -- the charge net of refunds at the time it was booked
    commission_paise   integer NOT NULL,
    status             character varying(12) NOT NULL DEFAULT 'accrued', -- accrued | paid | void (void by hand, e.g. a refund)
    payout_id          uuid,
    created_at         timestamp with time zone NOT NULL DEFAULT now()
);
