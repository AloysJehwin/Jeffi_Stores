import 'server-only'
import { siteAiAvailable } from '@/lib/site/ai-status'
import { themeOfDirection } from '@/lib/site/themes/catalog'
import { getDraft } from '@/lib/tenant-registry'
import { intlBillingEnabled, platformPay } from '@controller/lib/region/intl-billing'
import { ownerDraftRegion } from '@controller/lib/region/draft-region'
import { allowanceOf, designPaid } from './allowance'
import { buildRunning, claimBuild, getStudioSession, unbuiltStudioForTenant, type StudioSession } from './sessions'

// A store's AI design is paid for in the wizard and built there at once (./design-payment.ts). The store's setup builds
// what is left (provisioning: begun at preflight, finished and installed at build_site): a paid design that never
// finished, one promised free before payment moved into the wizard, or one from abroad while online payment there is
// off. The setup starts with the first payment, or with the approval when the administrator made payment optional.

/** The AI design saved for this store that the setup builds (or finishes), if there is one. */
export async function savedDesign(tenantId: string): Promise<StudioSession | null> {
  const s = await unbuiltStudioForTenant(tenantId)
  if (!s || themeOfDirection(s.direction) || allowanceOf(s).free === 'used') return null
  if (designPaid(s) === 'ai' || s.free_promised_at || s.free_used_at) return s
  return (await platformPay(tenantId)) === 'ask' ? s : null
}

/**
 * What the setup may make of the store's site when the studio left none: 'any' (the AI from the owner's words, or the
 * default theme) for owners told it was free before payment moved into Your site, who paid for the AI's design, or abroad
 * while online payment there is off; 'theme' (the default theme) for one who paid for a theme never applied; else null,
 * and the store keeps its standard pages for the owner to design in Site Builder.
 */
export async function setupSiteAllowed(ownerId: string, tenantId: string): Promise<'any' | 'theme' | null> {
  const s = await getStudioSession(ownerId).catch(() => null)
  const paid = designPaid(s)
  if (s?.free_promised_at || paid === 'ai') return 'any'
  if ((await platformPay(tenantId).catch(() => 'india')) === 'ask') return 'any'
  return paid === 'theme' ? 'theme' : null
}

/**
 * Whether the store's setup installs this studio's site: not when the owner takes our standard design (none chosen
 * reads as it), brings a backup's site back, or takes a ready-made theme over an AI design that was never built
 * (build_site, provisioning/steps.ts).
 */
export async function installedBySetup(s: StudioSession): Promise<boolean> {
  const d = (await getDraft(s.owner_id).catch(() => null))?.data ?? {}
  const mode = (d.site as { mode?: string } | undefined)?.mode
  if ((mode !== 'ai' && mode !== 'theme') || d.restorePreviousData || (d.restore as { database?: boolean } | undefined)?.database) return false
  if (Object.keys(s.pages ?? {}).length > 0) return true
  if (mode === 'theme') return false
  // An AI design the setup builds (savedDesign): paid for, promised free, begun, or from abroad while payment is off.
  if (designPaid(s) === 'ai' || s.free_promised_at || s.free_used_at) return true
  return !(await ownerDraftRegion(s.owner_id)).isIndia && !(await intlBillingEnabled())
}

/**
 * Builds the saved design in the background, or resumes one that stopped; its progress is on the session. False when
 * Claude is unreachable or another request has the build. A ready-made theme's site has nothing to build: a build would
 * find every page there and use the paid design up, so it waits for "Design with AI instead".
 */
export async function startSavedDesign(s: StudioSession): Promise<boolean> {
  if (themeOfDirection(s.direction) || buildRunning(s) || !(await siteAiAvailable('platform'))) return false
  // Loaded only here: the studio's load route reads this file too.
  const { runStudioBuild } = await import('./build')
  const claimed = await claimBuild(s.id)
  if (!claimed) return false
  void runStudioBuild(claimed, () => {}).catch(err => console.error('[studio] the setup’s design failed:', (err as Error).message))
  return true
}
