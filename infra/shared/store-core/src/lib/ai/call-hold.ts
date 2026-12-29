import { preauthorize, settle, type Capability, type UsageUnits } from './billing'

// A gateway call priced by its result (text, vision, embeddings, speech, OCR) holds its estimate on the payer's wallet
// before the provider is called: AiWalletError (402) when the wallet can't cover it, and concurrent calls each hold
// their own, so they can't overdraw it. The hold is trued up to the real price once the call answers and refunded when
// it delivers nothing (one ledger row, 'ai:<usage id>'). Images and video hold the same way in ./media.ts.

export interface CallResult {
  /** The provider and model that answered; omitted, the hold's 'auto' row prices it (the dearest). */
  provider?: string
  model?: string
  units: UsageUnits[]
  costInr?: number
  latencyMs?: number
  cache?: string | null
}

/** Holds a call's estimate; returns the ai_usage id to settle. */
export async function holdCall(feature: string, capability: Capability, estimate: UsageUnits[]): Promise<string> {
  return (await preauthorize({ feature, capability, provider: 'auto', model: 'auto', estimateUnits: estimate })).usageId
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 500)

/** Trues the hold up to the call's price. The caller has already metered the cost. Never throws. */
export async function settleCall(usageId: string, r: CallResult, note?: string): Promise<void> {
  await settle(usageId, {
    provider: r.provider,
    model: r.model,
    units: r.units,
    costInr: Number(r.costInr ?? 0),
    latencyMs: r.latencyMs,
    cache: r.cache ?? null,
    status: 'ok',
    error: note,
    costMetered: true,
  }).catch(err => console.warn('[ai-billing] settle failed:', message(err)))
}

/** Refunds the hold of a call that delivered nothing. Never throws. */
export async function releaseCall(usageId: string, why: unknown): Promise<void> {
  await settle(usageId, { units: [], costInr: 0, status: 'failed', error: message(why), costMetered: true }).catch(err =>
    console.warn('[ai-billing] hold release failed:', message(err))
  )
}
