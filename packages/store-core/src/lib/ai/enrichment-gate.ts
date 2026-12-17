import 'server-only'
import { NextResponse } from 'next/server'
import { enrichmentOn, EnrichmentOffError } from './enrichment'

/** A 403 when the billed store has AI enrichment off, before any work or charge; null when it is on. */
export async function refuseWhenEnrichmentOff(tenantId?: string | null): Promise<NextResponse | null> {
  if (await enrichmentOn(tenantId)) return null
  let error = new EnrichmentOffError().message
  try {
    error = (await (await import('next-intl/server')).getTranslations('admin.core'))('api.ai.enrichmentOff')
  } catch {}
  return NextResponse.json({ error, code: 'enrichment_off' }, { status: 403 })
}

/** GET on an enrich route: whether its "AI enrich" buttons show. */
export async function enrichmentStatus(tenantId?: string | null): Promise<NextResponse> {
  return NextResponse.json({ enabled: await enrichmentOn(tenantId) })
}
