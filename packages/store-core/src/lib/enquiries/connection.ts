import { storePublicBaseUrl } from '@/lib/merchant/store-url'
import { queryMany } from '@/lib/shared/db'
import { resolveTenant } from '@/lib/tenancy/tenant-context'
import { deleteEnquiryCreds, enquiryCreds, newToken, saveEnquiryCreds, type EnquiryCreds } from './creds'
import { backWindow, type PullReport, type PullSource } from './pull'
import { enquirySource, ENQUIRY_SOURCES, type EnquirySource } from './sources'
import { sourceStates, startSource, stopSource, type SourceState } from './state'
import { processEnquiries } from './store'
import { pullWith } from './sync'

// Connecting a source with the store's own access: what the settings show, and what their buttons do.

export interface EnquirySourceStatus {
  id: EnquirySource
  connected: boolean
  connectedAt: string | null
  /** The address the site calls; only for those who may change the connection. */
  address: string | null
  oldAddressUntil: string | null
  fields: { key: string; secret: boolean; optional: boolean; set: boolean; value: string | null }[]
  lastPushAt: string | null
  lastReadAt: string | null
  problem: { code: string; said: string | null; at: string | null } | null
  /** Not asked before then: the site wanted a pause. */
  pausedUntil: string | null
  /** Older enquiries still being read: from the far end up to here. */
  older: { from: string; to: string } | null
  counts: { total: number; fresh: number; week: number }
}

/** What a test or a first reading came to, for the panel to put into words. */
export interface SourceTest {
  state: PullReport['state']
  read: number
  added: number
  problem: string | null
  said: string | null
  nextAt: string | null
}

/** Days an old address goes on working after a change: JustDial's staff enter the new one by hand. */
export const OLD_ADDRESS_DAYS = 7

const iso = (d: Date | null | undefined) => d?.toISOString() ?? null

async function addressOf(source: EnquirySource, creds: EnquiryCreds | null): Promise<string | null> {
  if (!creds?.token) return null
  const tenant = await resolveTenant().catch(() => null)
  const base = tenant?.slug ? `https://${tenant.slug}.${process.env.PLATFORM_DOMAIN || 'jeffistores.in'}` : await storePublicBaseUrl()
  return `${base}/api/webhooks/enquiries/${source}/${creds.token}`
}

async function statusOf(source: EnquirySource, state: SourceState | undefined, counts: EnquirySourceStatus['counts'], canWrite: boolean): Promise<EnquirySourceStatus> {
  const creds = await enquiryCreds(source)
  const paused = state?.pauseUntil && state.pauseUntil.getTime() > Date.now()
  const old = creds?.oldToken && creds.oldUntil && Date.parse(creds.oldUntil) > Date.now()
  return {
    id: source,
    connected: !!creds,
    connectedAt: iso(state?.connectedAt),
    address: canWrite ? await addressOf(source, creds) : null,
    oldAddressUntil: old ? creds.oldUntil! : null,
    fields: enquirySource(source).fields.map(f => {
      const v = creds?.fields[f.key]
      return { key: f.key, secret: !!f.secret, optional: !!f.optional, set: !!v, value: f.secret || !v ? null : v }
    }),
    lastPushAt: iso(state?.lastPushAt),
    lastReadAt: iso(state?.lastOkAt),
    problem: state?.lastError ? { code: state.lastError, said: state.lastErrorText, at: iso(state.lastErrorAt) } : null,
    pausedUntil: paused ? iso(state.pauseUntil) : null,
    older: state?.backFrom && state.backTo ? { from: iso(state.backFrom)!, to: iso(state.backTo)! } : null,
    counts,
  }
}

const NONE = { total: 0, fresh: 0, week: 0 }

async function countsBySource(): Promise<Map<string, EnquirySourceStatus['counts']>> {
  const rows = await queryMany<{ source: string; total: number; fresh: number; week: number }>(
    `SELECT source, count(*)::int AS total, count(*) FILTER (WHERE status = 'new' AND NOT quiet)::int AS fresh,
            count(*) FILTER (WHERE received_at >= now() - interval '7 days')::int AS week
       FROM channel_enquiries GROUP BY source`
  )
  return new Map(rows.map(r => [r.source, { total: r.total, fresh: r.fresh, week: r.week }]))
}

export async function sourceStatuses(canWrite: boolean): Promise<EnquirySourceStatus[]> {
  const [states, counts] = await Promise.all([sourceStates(), countsBySource()])
  return Promise.all(ENQUIRY_SOURCES.map(s => statusOf(s.id, states.get(s.id), counts.get(s.id) ?? NONE, canWrite)))
}

export async function sourceStatus(source: EnquirySource, canWrite: boolean): Promise<EnquirySourceStatus> {
  return (await sourceStatuses(canWrite)).find(s => s.id === source)!
}

async function firstLook(source: PullSource, creds: EnquiryCreds): Promise<SourceTest | null> {
  const report = await pullWith(source, creds, true)
  if (!report) return null
  await processEnquiries(report.added)
  return { state: report.state, read: report.read, added: report.added.length, problem: report.problem ?? null, said: report.said ?? null, nextAt: iso(report.nextAt) }
}

const pulls = (source: EnquirySource): source is PullSource => source !== 'justdial'

export type SaveOutcome = { ok: true; created: boolean; test: SourceTest | null } | { ok: false; missing: string[] }

/** Saves what was typed (a blank field keeps what is there), makes the address, and asks the site at once when a key is new. */
export async function saveSource(source: EnquirySource, typed: Record<string, string>): Promise<SaveOutcome> {
  const info = enquirySource(source)
  const current = await enquiryCreds(source)
  const fields = { ...(current?.fields ?? {}) }
  for (const f of info.fields) {
    const v = typed[f.key]?.trim()
    if (v) fields[f.key] = v
  }
  const missing = info.fields.filter(f => !f.optional && !fields[f.key]).map(f => f.key)
  if (missing.length) return { ok: false, missing }
  const creds: EnquiryCreds = { ...current, fields, ...(info.push && !current?.token ? { token: newToken() } : {}) }
  await saveEnquiryCreds(source, creds)
  const newKey = info.fields.some(f => fields[f.key] !== current?.fields[f.key])
  if (!current || newKey) await startSource(source, pulls(source) && newKey ? backWindow(source) : undefined)
  return { ok: true, created: !current, test: pulls(source) && newKey ? await firstLook(source, creds) : null }
}

/** Asks the site now, within its limits. Null: nothing to ask with (no key, or a site that only calls us). */
export async function testSource(source: EnquirySource): Promise<SourceTest | null> {
  const creds = pulls(source) ? await enquiryCreds(source) : null
  return creds && pulls(source) ? firstLook(source, creds) : null
}

/** A new address; the old one goes on working for some days unless it is to stop at once. False: not connected. */
export async function newAddress(source: EnquirySource, keepOld: boolean): Promise<boolean> {
  const current = await enquiryCreds(source)
  if (!current?.token) return false
  await saveEnquiryCreds(source, {
    fields: current.fields,
    token: newToken(),
    ...(keepOld ? { oldToken: current.token, oldUntil: new Date(Date.now() + OLD_ADDRESS_DAYS * 86_400_000).toISOString() } : {}),
  })
  return true
}

/** The key and the address stop counting; the enquiries that came in stay. */
export async function disconnectSource(source: EnquirySource): Promise<void> {
  await deleteEnquiryCreds(source)
  await stopSource(source)
}
