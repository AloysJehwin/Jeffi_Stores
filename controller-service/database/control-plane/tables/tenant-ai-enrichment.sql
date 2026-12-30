--
-- tenant_ai_enrichment: whether a store's AI enrichment (field "AI enrich", catalog enrichment, product copy) is on.
-- Every call is billed to the store, so it is off until the store's admin turns it on after seeing the price
-- (price_ack_inr: the per-call price shown then). No row = off. Read by the AI gateway (ai-gateway-service/gateway/src/enrich.ts)
-- and store-core (lib/ai/enrichment.ts).
--
CREATE TABLE IF NOT EXISTS public.tenant_ai_enrichment (
    tenant_id      uuid NOT NULL,
    enabled        boolean NOT NULL DEFAULT false,
    price_ack_inr  numeric(12,4),
    changed_by     character varying(255),
    changed_at     timestamp with time zone NOT NULL DEFAULT now()
);
