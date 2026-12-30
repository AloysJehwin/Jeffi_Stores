import { enquiryCreds, type EnquiryCreds } from './creds'
import { tellOfProblem } from './notify'
import { pullIndiamart, pullTradeindia, type PullReport, type PullSource } from './pull'
import { needsStore } from './sources'
import { processEnquiries } from './store'

/** Asks a source for enquiries with the store's own key; null when it has none. */
export function pullWith(source: PullSource, creds: EnquiryCreds | null, force = false): Promise<PullReport> | null {
  const f = creds?.fields ?? {}
  if (source === 'indiamart') return f.crm_key ? pullIndiamart(f.crm_key, { force }) : null
  return f.userid && f.profile_id && f.key ? pullTradeindia({ userid: f.userid, profile_id: f.profile_id, key: f.key }, { force }) : null
}

export interface SyncOutcome {
  /** Per connected source: what happened, in counts and codes only. */
  sources: Record<string, { state: string; read: number; added: number; problem?: string }>
  matched: number
}

/** The scheduled job of one store: what is new at IndiaMART and TradeIndia, then the enquiries still to be matched. */
export async function syncEnquiries(): Promise<SyncOutcome> {
  const out: SyncOutcome = { sources: {}, matched: 0 }
  for (const source of ['indiamart', 'tradeindia'] as const) {
    try {
      const report = await pullWith(source, await enquiryCreds(source))
      if (!report) continue
      out.sources[source] = { state: report.state, read: report.read, added: report.added.length, ...(report.problem ? { problem: report.problem } : {}) }
      if (report.first && needsStore(report.problem)) await tellOfProblem(source)
      out.matched += await processEnquiries(report.added)
    } catch (e) {
      // One source in trouble doesn't keep the other waiting.
      const problem = (e as { code?: string })?.code ?? (e as Error)?.name ?? 'error'
      out.sources[source] = { state: 'failed', read: 0, added: 0, problem }
      console.error(`[enquiries] ${source}: run failed`, problem)
    }
  }
  out.matched += await processEnquiries(null)
  return out
}
