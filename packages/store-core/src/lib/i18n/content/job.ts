// The content_translation cron (per store, through the fan-out) and the detached run after an admin save.
import { resolveTenant, runWithTenantContext } from '@/lib/tenancy/tenant-context'
import type { ContentEntityName } from './registry'
import { backfillStep, mergeRunState, queueTranslations, readJobState, removeOrphans, sweepChanges, writeJobState } from './queue'
import { drainTranslationQueue, type DrainResult } from './worker'

const DAY_MS = 24 * 60 * 60 * 1000

export type JobRun = { paused: boolean; queued: number; orphans: number; drain: DrainResult | null }

async function storeNamespace(): Promise<string> {
  return (await resolveTenant())?.tenantId ?? 'platform'
}

export async function runContentTranslationJob(opts: { maxCalls?: number } = {}): Promise<JobRun> {
  let state = await readJobState()
  if (state.paused) return { paused: true, queued: 0, orphans: 0, drain: null }
  const catalog = await import('./entities/catalog-jobs')
  // Attribute and option texts become catalog_terms rows before the sweep looks for changes.
  await catalog.beforeSweep()
  const swept = await sweepChanges(state)
  state = swept.state
  const filled = await backfillStep(state)
  state = filled.state
  // Nothing else notices a deleted product; once a day is enough.
  let orphans = 0
  if (!state.orphansAt || Date.now() - Date.parse(state.orphansAt) > DAY_MS) {
    orphans = await removeOrphans()
    state = { ...state, orphansAt: new Date().toISOString() }
  }
  await writeJobState(mergeRunState(await readJobState(), state))
  const drain = await drainTranslationQueue({ cacheNamespace: await storeNamespace(), maxCalls: opts.maxCalls })
  // Translated names get their URL slugs.
  await catalog.afterDrain()
  return { paused: false, queued: swept.queued + filled.queued, orphans, drain }
}

const AFTER_SAVE_CALLS = 6

/**
 * Queues one entity's changes and translates them in the background, so a saved product reads translated within
 * seconds instead of at the next cron. Never throws into the caller; the cron picks up whatever this leaves.
 */
export async function translateAfterSave(entity: ContentEntityName, ids: string[]): Promise<void> {
  try {
    const ctx = await resolveTenant()
    const cacheNamespace = ctx?.tenantId ?? 'platform'
    const queued = await queueTranslations(entity, ids)
    if (!queued || (await readJobState()).paused) return
    const run = () => drainTranslationQueue({ cacheNamespace, entity, ids, maxCalls: AFTER_SAVE_CALLS })
    void (ctx ? runWithTenantContext(ctx, run) : run()).catch(err =>
      console.warn('[content-translation] background run failed:', (err as Error).message)
    )
  } catch (err) {
    console.warn('[content-translation] queueing failed:', (err as Error).message)
  }
}
