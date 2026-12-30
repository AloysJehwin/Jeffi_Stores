import 'server-only'
import { aiChatAt, type AiChatRequest, type AiChatResponse } from '@/lib/shared/ai-client'
import { assertEnrichmentOn, ENRICHMENT_FEATURE, EnrichmentOffError } from './enrichment'

// Every AI enrichment (field "AI enrich", catalog and entity enrichment, product copy, FAQs, form fill) goes through
// here: refused before anything is held or sent when the store has enrichment off, then POST /v1/enrich, which checks
// the switch again and prices the call as enrichment.

export type AiEnrichRequest = Omit<AiChatRequest, 'modelHint'>

const offAtGateway = (e: unknown) => /HTTP 403/.test(String((e as Error)?.message)) && /enrichment_off/.test(String((e as Error)?.message))

export async function aiEnrich(req: AiEnrichRequest): Promise<AiChatResponse> {
  await assertEnrichmentOn()
  try {
    return await aiChatAt('/v1/enrich', { ...req, feature: req.feature ?? ENRICHMENT_FEATURE, modelHint: 'enrich' })
  } catch (e) {
    if (offAtGateway(e)) throw new EnrichmentOffError()
    throw e
  }
}

export { EnrichmentOffError }
