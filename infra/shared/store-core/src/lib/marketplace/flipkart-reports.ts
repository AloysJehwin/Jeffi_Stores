import { randomUUID } from 'crypto'
import { NextResponse } from 'next/server'
import type { AdminJWTPayload } from '@/lib/auth/jwt'
import { runChange } from '@/lib/channels/change-log'
import { actorOf, channelError } from '@/lib/channels/route'
import { errorText } from '@/lib/channels/sync-run'
import { readSetting, writeSettings } from '@/lib/google-ads/notify'
import { resolveMarketplaceCreds } from '@/lib/integrations/resolve'
import { queryMany } from '@/lib/shared/db'
import { endpointUrl, resolveEndpoints, type ResolvedEndpoints } from './endpoints'
import { flipkartAccessToken, flipkartTokenKey } from './flipkart-auth'
import { istDate, logShapeOnce } from './flipkart-shapes'
import { MarketplaceApiError, marketplaceJson } from './http'
import { importSettlementLines, mappingErrors, normalizeSettlementRows, savedSettlementMapping, suggestSettlementColumns, type NormalizedLine, type SettlementMapping } from './settlements'
import { readSheets } from './sheet'

// Flipkart settlements through the Reports API (seller.flipkart.com/api-docs, reports-api-docs): ask for
// the settled transaction ledger, wait for it, download and import it. Flipkart sells this API to
// partners only, so uploading the Seller Hub report stays the other way in.
// The file's format, its columns and how the download is signed are undocumented: the first report logs them.

const REPORT_TYPE = 'settled_transaction_ledger'
const STATE_KEY = 'flipkart_settlement_report'
const DAY = 86_400_000
const MAX_BYTES = 25 * 1024 * 1024
const MAX_REPORT_ROWS = 100_000
/** Sheets that only repeat the others as totals or explain them. */
const SKIP_SHEET = /summary|total|disclaimer|help|glossary|index/i
const ENROL = "Flipkart's Reports API is a paid partner service and refused this account. Ask api-partner-support@flipkart.com to enable it, or upload the report."

interface PullState {
  reportId?: string | null
  from?: string
  to?: string
  requestedAt?: string
  /** Last day already imported. */
  lastTo?: string
  /** Set once Flipkart accepts a request, after which the sync cron collects reports on its own. */
  auto?: boolean
}

export interface PullOutcome {
  status: 'requested' | 'pending' | 'imported' | 'failed' | 'skipped'
  message: string
  lines?: number
  matched?: number
}

const bare = (v: string | null | undefined) => v?.replace(/^['"=]+|['"]+$/g, '').replace(/^OI:\s*/i, '').trim() || null

/** Every sheet that has an amount and a payout reference or date, with the saved column mapping where it fits. */
export function parseSettlementReport(buf: Buffer, saved: SettlementMapping | null): { lines: NormalizedLine[]; sheets: string[] } {
  const all = readSheets(buf, MAX_REPORT_ROWS)
  logShapeOnce('settlement report headers', all.map(s => ({ sheet: s.name, headers: s.headers })))
  const lines: NormalizedLine[] = []
  const sheets: string[] = []
  for (const sheet of all) {
    if (SKIP_SHEET.test(sheet.name)) continue
    const mapping = saved && !mappingErrors(saved, sheet.headers).length ? saved : suggestSettlementColumns('flipkart', sheet.headers)
    if (mappingErrors(mapping, sheet.headers).length || !(mapping.settlement_ref || mapping.settled_on)) continue
    sheets.push(sheet.name)
    for (const l of normalizeSettlementRows(sheet, mapping, d => `FK-API-${d ?? 'undated'}`).lines) {
      lines.push({ ...l, externalOrderId: bare(l.externalOrderId), externalLineId: bare(l.externalLineId) })
    }
  }
  return { lines, sheets }
}

function safeUrl(value: string): URL {
  const u = new URL(value)
  const host = u.hostname
  if (u.protocol !== 'https:' || !host.includes('.') || host.startsWith('[') || /^[\d.]+$/.test(host) || /\.(local|internal)$/i.test(host)) {
    throw new Error('Flipkart gave a report link we will not open.')
  }
  return u
}

/** The token goes only to the API host; a redirect is followed once, without it. */
async function download(location: string, ep: ResolvedEndpoints, token: string): Promise<Buffer> {
  const get = (url: URL, headers: Record<string, string>) => fetch(url, { headers, redirect: 'manual', signal: AbortSignal.timeout(120_000) })
  let url = safeUrl(location)
  const ours = url.host === new URL(ep.base).host
  let res = await get(url, ours ? { [ep.headers.auth]: `${ep.headers.authScheme} ${token}`.trim() } : {})
  const next = res.headers.get('location')
  if (res.status >= 300 && res.status < 400 && next) {
    url = safeUrl(new URL(next, url).toString())
    res = await get(url, {})
  }
  if (!res.ok) throw new Error(`Flipkart's report download returned HTTP ${res.status}.`)
  const tooBig = 'The Flipkart report is too large. Upload it in parts instead.'
  if (Number(res.headers.get('content-length') ?? 0) > MAX_BYTES) throw new Error(tooBig)
  const buf = Buffer.from(await res.arrayBuffer())
  if (buf.length > MAX_BYTES) throw new Error(tooBig)
  return buf
}

/** The API must not undo a payout the owner uploaded. */
async function notUploaded(lines: NormalizedLine[]): Promise<NormalizedLine[]> {
  if (!lines.length) return lines
  const held = await queryMany<{ ref: string }>(
    `SELECT settlement_ref AS ref FROM marketplace_settlements WHERE channel = 'flipkart' AND source = 'upload' AND settlement_ref = ANY($1::text[])`,
    [[...new Set(lines.map(l => l.settlementRef))]]
  )
  const keep = new Set(held.map(h => h.ref))
  return lines.filter(l => !keep.has(l.settlementRef))
}

async function loadState(): Promise<PullState> {
  try {
    return JSON.parse((await readSetting(STATE_KEY)) ?? '{}') ?? {}
  } catch {
    return {}
  }
}
const saveState = (s: PullState) => writeSettings({ [STATE_KEY]: JSON.stringify(s) })

/** Collects the report already asked for, else asks for the next range. The cron (`manual: false`)
 * starts only after a request Flipkart accepted, and asks at most once a day. */
export async function pullFlipkartSettlements({ manual, now = new Date() }: { manual: boolean; now?: Date }): Promise<PullOutcome> {
  const creds = await resolveMarketplaceCreds('flipkart')
  const f = creds?.fields ?? {}
  if (!creds || (!f.refresh_token && !f.app_id)) return { status: 'skipped', message: 'Connect Flipkart first.' }
  if (creds.mode === 'mock') return { status: 'skipped', message: 'There are no settlement reports in test mode.' }
  const state = await loadState()
  if (!manual && !state.auto) return { status: 'skipped', message: 'Pull once from the Settlements page first.' }

  const ep = resolveEndpoints('flipkart', creds)
  const token = (force: boolean) => flipkartAccessToken(ep, f, force)
  const call = { auth: { getToken: token, header: ep.headers.auth, scheme: ep.headers.authScheme }, paceKey: flipkartTokenKey(ep, f), perSecond: ep.rateLimit.perSecond }
  const age = state.requestedAt ? now.getTime() - Date.parse(state.requestedAt) : Infinity
  const refused = (e: unknown) => (e instanceof MarketplaceApiError && (e.status === 401 || e.status === 403) ? ENROL : errorText(e))

  if (state.reportId) {
    const period = `${state.from} to ${state.to}`
    const drop = () => saveState({ ...state, reportId: null })
    try {
      const detail = await marketplaceJson({ ...call, url: `${endpointUrl(ep, 'settlements', { taskId: state.reportId })}/detail` })
      logShapeOnce('report detail', detail)
      const status = String(detail?.status ?? '').toUpperCase()
      if (status === 'FAILED' || status === 'EXPIRED') {
        await drop()
        return { status: 'failed', message: `Flipkart's report for ${period} ${status.toLowerCase()}. Pull again.` }
      }
      if (status !== 'COMPLETED' || !detail?.location) {
        if (age <= DAY) return { status: 'pending', message: `Flipkart is still preparing the report for ${period}. Try again in a few minutes.` }
        await drop()
        return { status: 'failed', message: `Flipkart did not finish the report for ${period} within a day. Pull again.` }
      }
      const buf = await download(String(detail.location), ep, await token(false))
      const report = parseSettlementReport(buf, await savedSettlementMapping('flipkart'))
      if (!report.sheets.length) {
        await drop()
        return { status: 'failed', message: 'The Flipkart report has no settlement columns we recognise. Download it from Seller Hub and upload it to map them.' }
      }
      const lines = await notUploaded(report.lines)
      const done = lines.length ? await importSettlementLines('flipkart', lines, { fileName: `Flipkart report ${period}`, source: 'api' }) : { lines: 0, matched: 0 }
      await saveState({ ...state, reportId: null, lastTo: state.to })
      const message = lines.length
        ? `Imported ${done.lines} settlement line(s) for ${period}.`
        : report.lines.length
          ? `The payouts for ${period} were already uploaded.`
          : `Flipkart reports no settlements for ${period}.`
      return { status: 'imported', message, lines: done.lines, matched: done.matched }
    } catch (e) {
      // Kept for another try unless it has been failing for a day.
      if (age > DAY) await drop()
      return { status: 'failed', message: refused(e) }
    }
  }

  if (!manual && age < DAY) return { status: 'skipped', message: 'Already asked today.' }
  const to = istDate(new Date(now.getTime() - DAY))
  // A week of overlap picks up late rows; never more than 90 days back.
  const since = state.lastTo ? new Date(Date.parse(state.lastTo) - 7 * DAY).toISOString().slice(0, 10) : istDate(new Date(now.getTime() - 30 * DAY))
  const floor = istDate(new Date(now.getTime() - 90 * DAY))
  const from = since < floor ? floor : since
  try {
    const res = await marketplaceJson({
      ...call,
      url: endpointUrl(ep, 'settlements', { taskId: REPORT_TYPE }),
      method: 'POST',
      body: { correlation_id: randomUUID(), parameters: { from_date: from, to_date: to } },
    })
    logShapeOnce('report request', res)
    const reportId = String(res?.report_id ?? res?.reportId ?? '')
    if (!reportId) throw new Error('Flipkart accepted the request but returned no report id.')
    await saveState({ ...state, reportId, from, to, requestedAt: now.toISOString(), auto: true })
    return { status: 'requested', message: `Asked Flipkart for ${from} to ${to}. It is collected automatically; pull again in a few minutes to see it sooner.` }
  } catch (e) {
    await saveState({ ...state, reportId: null, requestedAt: now.toISOString() })
    return { status: 'failed', message: refused(e) }
  }
}

/** POST /api/admin/flipkart/settlements/pull */
export async function settlementsPullPost(admin: AdminJWTPayload): Promise<NextResponse> {
  try {
    const outcome = await runChange(
      {
        channel: 'flipkart',
        action: 'settlements.pull',
        entityType: 'settlement',
        summary: 'Pulled Flipkart settlements through the Reports API',
        apply: async () => {
          const r = await pullFlipkartSettlements({ manual: true })
          if (r.status === 'failed' || r.status === 'skipped') throw new Error(r.message)
          return r
        },
      },
      actorOf(admin),
      false
    )
    if (!outcome.ok) return NextResponse.json({ error: outcome.problems.join(' '), problems: outcome.problems }, { status: 400 })
    return NextResponse.json({ ok: true, ...outcome.result })
  } catch (e) {
    return channelError(e)
  }
}
