import 'server-only'
import { siteAiAvailable } from '@/lib/site/ai-status'
import { themeOfDirection } from '@/lib/site/themes/catalog'
import { getDraft } from '@/lib/tenant-registry'
import { allowanceOf } from './allowance'
import { buildRunning, claimBuild, unbuiltStudioForTenant, type StudioSession } from './sessions'

// A store's free AI design is built once its plan is paid, not in the wizard: the wizard saves the brief, the pages and
// the look, and the store's setup builds them (provisioning: begun at preflight, finished and installed at build_site).
// The setup starts with the first payment, or with the approval when the administrator made payment optional.

/** The AI design the owner saved for this store and that is still to be built (or finished), if there is one. */
export async function savedDesign(tenantId: string): Promise<StudioSession | null> {
  const s = await unbuiltStudioForTenant(tenantId)
  return s && !themeOfDirection(s.direction) && allowanceOf(s).free !== 'used' ? s : null
}

/**
 * Whether the store's setup installs this studio's site: not when the owner designs it themselves, brings a backup's
 * site back, or takes a ready-made theme over an AI design that was never built (build_site, provisioning/steps.ts).
 */
export async function installedBySetup(s: StudioSession): Promise<boolean> {
  const d = (await getDraft(s.owner_id).catch(() => null))?.data ?? {}
  const mode = (d.site as { mode?: string } | undefined)?.mode
  if (mode === 'self' || d.restorePreviousData || (d.restore as { database?: boolean } | undefined)?.database) return false
  return mode !== 'theme' || Object.keys(s.pages ?? {}).length > 0
}

/**
 * Builds the saved design in the background, or resumes one that stopped; its progress is on the session. False when
 * Claude is unreachable or another request has the build.
 */
export async function startSavedDesign(s: StudioSession): Promise<boolean> {
  if (buildRunning(s) || !(await siteAiAvailable('platform'))) return false
  // Loaded only here: the studio's load route reads this file too.
  const { runStudioBuild } = await import('./build')
  const claimed = await claimBuild(s.id)
  if (!claimed) return false
  void runStudioBuild(claimed, () => {}).catch(err => console.error('[studio] the setup’s design failed:', (err as Error).message))
  return true
}
