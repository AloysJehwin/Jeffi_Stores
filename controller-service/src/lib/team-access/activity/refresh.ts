import { connectorFor, liveCallsAllowed } from '../connectors'
import { fetchAwsActivity } from './aws'
import { fetchAzureActivity } from './azure'
import { fetchGithubActivity } from './github'
import { purgeActivity, saveEvents, setCursor } from './store'
import { trimError, type ActivitySystem, type FetchResult, type SourceResult } from './types'

const FETCHERS: Record<ActivitySystem, () => Promise<FetchResult>> = { github: fetchGithubActivity, azure: fetchAzureActivity, aws: fetchAwsActivity }

export interface SystemSummary {
  events: number
  sources: SourceResult[]
}
export type RefreshSummary = { skipped: string } | { systems: Partial<Record<ActivitySystem, SystemSummary>>; purged: number }

/** Pulls each configured system's activity into the cache; one source failing never stops the others. */
export async function refreshActivity(): Promise<RefreshSummary> {
  if (!liveCallsAllowed()) return { skipped: 'Live calls are off outside production.' }
  const systems: Partial<Record<ActivitySystem, SystemSummary>> = {}
  for (const system of Object.keys(FETCHERS) as ActivitySystem[]) {
    if (!connectorFor(system)?.status().configured) continue
    try {
      const r = await FETCHERS[system]()
      let saved = 0
      try {
        saved = await saveEvents(r.events)
      } catch (err) {
        for (const s of r.sources) s.error = s.error ?? trimError(err)
      }
      for (const s of r.sources) {
        // A failed save keeps the cursor where it was so the events are read again.
        await setCursor(system, s.source, s.error ? null : s.lastEventAt, s.error).catch(() => {})
      }
      systems[system] = { events: saved, sources: r.sources }
    } catch (err) {
      const error = trimError(err)
      await setCursor(system, '*', null, error).catch(() => {})
      systems[system] = { events: 0, sources: [{ system, source: '*', lastEventAt: null, error, events: 0 }] }
    }
  }
  const purged = await purgeActivity(180).catch(() => 0)
  return { systems, purged }
}
