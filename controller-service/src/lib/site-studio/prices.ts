import 'server-only'
import { getOwnerTenants } from '@/lib/tenant-registry'
import { ownerDraftRegion } from '@controller/lib/region/draft-region'
import { showcaseWalletTenant } from '@controller/lib/showcase/billing'
import { shownPrices } from '@controller/lib/showcase/shown-prices'
import { sessionShowcase } from '@controller/lib/showcase-builder/site'
import type { StudioPrices } from './allowance'
import type { StudioSession } from './sessions'

type Whose = Pick<StudioSession, 'owner_id' | 'product' | 'site_id'>

/**
 * Whose prices a studio shows and charges: the workspace whose AI wallet pays (a Showcase's, else the owner's active one),
 * or the country the owner signs up from while there is none. Reads only: it never makes a workspace.
 */
export async function priceWhere(s: Whose): Promise<{ tenantId: string | null; country?: string }> {
  if (s.product === 'showcase') {
    const site = await sessionShowcase(s)
    return { tenantId: site ? await showcaseWalletTenant(site) : null }
  }
  const tenantId = (await getOwnerTenants(s.owner_id).catch(() => [])).find(t => t.status === 'active')?.id ?? null
  if (tenantId) return { tenantId }
  const region = await ownerDraftRegion(s.owner_id).catch(() => null)
  return { tenantId, ...(region?.country ? { country: region.country } : {}) }
}

/** What an AI change and a redesign cost in this studio, to show; India's list when they can't be read. */
export async function studioPrices(s: Whose, locale?: string): Promise<StudioPrices> {
  const p = await shownPrices(await priceWhere(s).catch(() => ({})), locale)
  return { change: p.studio_change, redesign: p.showcase_redesign }
}
