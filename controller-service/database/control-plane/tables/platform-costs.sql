--
-- platform_costs: real bills the platform pays (controller lib/costs). One row per billed line and UTC day, as the
-- source reports it: AWS Cost Explorer (by service, and by store where its tenant tag is on the resource), Azure Cost
-- Management (by service), the Anthropic cost analytics API (by model), Twilio usage records (total), Razorpay fees
-- (per payment), and bills entered by hand (source 'manual', a period from `day` to `period_end`). A sync replaces its
-- source's rows for the days it read, so revised bills land; manual rows are never touched by a sync.
--
CREATE TABLE IF NOT EXISTS public.platform_costs (
    id          uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    source      character varying(16) NOT NULL,                  -- aws|azure|gcp|anthropic|twilio|razorpay|manual
    provider    character varying(32) NOT NULL,                  -- who billed it: aws, azure, anthropic, google, twilio, razorpay, ...
    service     character varying(160) DEFAULT ''::character varying NOT NULL, -- Amazon EC2, Azure OpenAI, a model, top-up fee, ...
    category    character varying(16) NOT NULL,                  -- ai|cloud|messaging|domains|fees|other|credits (negative)
    tenant_id   uuid,                                            -- the store it was for, when the bill says
    day         date NOT NULL,                                   -- UTC day billed; a manual bill's first day
    period_end  date,                                            -- a manual bill's last day (inclusive); null = one day
    amount      numeric(16,6) NOT NULL,                          -- in the bill's currency
    currency    character(3) NOT NULL,
    fx_rate     numeric(12,6) DEFAULT 1 NOT NULL,                -- currency → INR when stored
    amount_inr  numeric(16,4) NOT NULL,
    ref         character varying(160) DEFAULT ''::character varying NOT NULL, -- payment id, invoice number, ...
    note        text,
    created_by  character varying(255),                          -- a manual bill's controller member
    synced_at   timestamp with time zone DEFAULT now() NOT NULL
);

--
-- platform_cost_syncs: each bill source's last sync, for the Profitability page's Bills card.
--
CREATE TABLE IF NOT EXISTS public.platform_cost_syncs (
    source      character varying(16) NOT NULL,
    last_run_at timestamp with time zone,
    last_ok_at  timestamp with time zone,
    last_error  text,
    rows        integer DEFAULT 0 NOT NULL,                      -- rows the last good sync wrote
    range_from  date,                                            -- days it read
    range_to    date,
    amount_inr  numeric(16,2) DEFAULT 0 NOT NULL                 -- what those rows add up to
);

--
-- platform_cost_api_calls: billed API calls a bill source made per UTC day (Cost Explorer charges $0.01 a request).
-- lib/costs/budget.ts reserves a call here before sending it and refuses past the source's daily cap.
--
CREATE TABLE IF NOT EXISTS public.platform_cost_api_calls (
    source  character varying(16) NOT NULL,
    day     date NOT NULL,                                       -- UTC day
    calls   integer DEFAULT 0 NOT NULL
);
