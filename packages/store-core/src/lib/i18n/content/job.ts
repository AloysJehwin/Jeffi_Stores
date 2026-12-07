// The content_translation cron (per store, through the fan-out): marks changed rows out of date, moves a running
// backfill along, and finishes what was asked for. It never queues a translation of its own accord.
import { resolveTenant } from '@/lib/tenancy/tenant-context'
import { backfillStep, mergeRunState, readJobState, removeOrphans, sweepChanges, writeJobState } from './queue'
import { drainTranslationQueue, type DrainResult } from './worker'

const DAY_MS = 24 * 60 * 60 * 1000

export type JobRun = { paused: boolean; queued: number; stale: number; orphans: number; drain: DrainResult | null }

async function storeNamespace(): Promise<string> {
  return (await resolveTenant())?.tenantId ?? 'platform'
}

export async function runContentTranslationJob(opts: { maxCalls?: number } = {}): Promise<JobRun> {
  let state = await readJobState()
  if (state.paused) return { paused: true, queued: 0, stale: 0, orphans: 0, drain: null }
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
  return { paused: false, queued: filled.queued, stale: swept.stale, orphans, drain }
}
