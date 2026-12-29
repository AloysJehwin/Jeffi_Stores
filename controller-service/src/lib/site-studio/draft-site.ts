import { designPaid, type DesignKind } from './allowance'
import type { StudioSession } from './sessions'

// What an application's draft says about the store's site, read alike at the payment (./design-payment.ts), at submit
// and by the store's setup (./setup.ts, provisioning/steps.ts).

type DraftData = Record<string, any> | null | undefined

/** The store's data comes back from a backup, and its earlier site with it: no design is chosen or paid for. */
export const restoresSite = (data: DraftData): boolean => !!data?.restorePreviousData || !!data?.restore?.database

/**
 * The design chosen in Your site; null for our standard one. None on the draft reads as that too, unless the owner has
 * a design coming (paid for, promised free or begun, and in no store yet): drafts from before the choice was kept hold
 * none.
 */
export function chosenDesign(data: DraftData, s: StudioSession | null): DesignKind | null {
  const site = data?.site as { mode?: string; skip?: boolean } | undefined
  if (site?.mode === 'ai' || site?.mode === 'theme') return site.mode
  if (site?.mode || site?.skip || !s || s.installed_at) return null
  return designPaid(s) ?? (s.free_promised_at || s.free_used_at ? 'ai' : null)
}
