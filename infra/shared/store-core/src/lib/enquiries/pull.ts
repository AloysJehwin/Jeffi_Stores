import { EnquiryCallError } from './call'
import { INDIAMART_DAYS, INDIAMART_GAP_MS, INDIAMART_PAUSE_MS, INDIAMART_SPAN_MS, indiamartLeads } from './indiamart'
import { istDay, istMidnight, nextDay, type IndiamartTimeStyle } from './ist'
import { parseIndiamart, parseTradeindia } from './parse'
import { claimCall, saveProblem, saveProgress, sourceState, type SourceState } from './state'
import { storeEnquiries } from './store'
import { TRADEINDIA_DAYS, TRADEINDIA_GAP_MS, TRADEINDIA_PAGE, TRADEINDIA_PAUSE_MS, tradeindiaLeads, type TradeindiaKeys } from './tradeindia'

// Reading enquiries with the seller's own key: the net under IndiaMART's push, the only way at TradeIndia. New ones are read
// on from where the last whole answer ended, older ones backwards in between. The place moves only when a window has come in
// whole, so a call that fails, or a site that is down for days, loses nothing: the next run asks for the same again.

const MIN = 60_000
const DAY = 86_400_000
const KEY_PAUSE_MS = 60 * MIN

export type PullSource = 'indiamart' | 'tradeindia'

export interface PullReport {
  source: PullSource
  /** waiting: the site may not be asked yet; idle: nothing is due. */
  state: 'read' | 'waiting' | 'idle' | 'failed'
  /** Ids of enquiries that were not there before. */
  added: string[]
  read: number
  problem?: string
  said?: string | null
  /** The call before did not end this way. */
  first?: boolean
  nextAt?: Date
}

/** When a new key is saved: how far back to read, and from when on the site shows the older ones. */
export const backWindow = (source: PullSource, now = Date.now()): { from: Date; after: Date | null } =>
  source === 'indiamart' ? { from: new Date(now - INDIAMART_DAYS * DAY), after: new Date(now + 25 * 60 * MIN) } : { from: new Date(now - TRADEINDIA_DAYS * DAY), after: null }

const nextAllowed = (s: SourceState | null, gapMs: number): Date => new Date(Math.max(s?.pauseUntil?.getTime() ?? 0, (s?.lastCallAt?.getTime() ?? 0) + gapMs))

async function failed(s: SourceState, source: PullSource, e: unknown, memo?: Record<string, unknown>, got: Pick<PullReport, 'added' | 'read'> = { added: [], read: 0 }): Promise<PullReport> {
  if (!(e instanceof EnquiryCallError)) throw e
  const pauseMs = e.problem === 'too_often' ? (source === 'indiamart' ? INDIAMART_PAUSE_MS : TRADEINDIA_PAUSE_MS) : e.problem === 'key' ? KEY_PAUSE_MS : 0
  await saveProblem(source, { problem: e.problem, said: e.said, pauseMs, memo })
  return { source, state: 'failed', ...got, problem: e.problem, said: e.said, first: s.lastError !== e.problem }
}

// ── IndiaMART ────────────────────────────────────────────────────────────────

/** Read on this long before the last end: they advise it, for enquiries that reach their list late. */
const OVERLAP_MS = 5 * MIN
/** New ones are due again after this; the calls in between are for older ones. */
const FORWARD_MS = 9 * MIN

type Asked = 'new' | 'old'

/** They print two ways of writing the time and don't say which one a key takes. Until enquiries of the time asked for have
 *  come back, an empty answer is asked for once more in the other way before the place moves. */
interface IndiamartMemo {
  /** The way that has worked. */
  style?: IndiamartTimeStyle
  /** The way they refused last. */
  refused?: IndiamartTimeStyle
  /** The way that got nothing for the window still open. */
  empty?: Partial<Record<Asked, IndiamartTimeStyle>>
  /** A window that came back cut short is asked for in smaller parts. */
  spanMs?: number
}

const flip = (style: IndiamartTimeStyle): IndiamartTimeStyle => (style === 'month' ? 'digits' : 'month')

export async function pullIndiamart(key: string, opts: { force?: boolean; now?: () => number } = {}): Promise<PullReport> {
  const source = 'indiamart'
  const now = (opts.now ?? Date.now)()
  const before = await sourceState(source)
  const oldest = now - INDIAMART_DAYS * DAY
  const newDue = opts.force || !before?.fetchedUntil || before.fetchedUntil.getTime() <= now - FORWARD_MS
  const oldDue = !!before?.backTo && before.backTo.getTime() > oldest && (before.backAfter?.getTime() ?? 0) <= now
  if (!newDue && !oldDue) return { source, state: 'idle', added: [], read: 0 }

  const s = await claimCall(source, INDIAMART_GAP_MS, opts.force)
  if (!s) return { source, state: 'waiting', added: [], read: 0, nextAt: nextAllowed(before, INDIAMART_GAP_MS) }
  const memo = s.memo as IndiamartMemo
  const asked: Asked = newDue ? 'new' : 'old'
  const nothingBy = memo.empty?.[asked]
  const style = memo.style ?? (memo.refused ? flip(memo.refused) : nothingBy ? flip(nothingBy) : 'month')
  const span = memo.spanMs ?? INDIAMART_SPAN_MS
  const backFrom = Math.max(oldest, s.backFrom?.getTime() ?? oldest)
  const from = newDue ? Math.max(oldest, s.fetchedUntil ? s.fetchedUntil.getTime() - OVERLAP_MS : now - INDIAMART_SPAN_MS) : Math.max(backFrom, s.backTo!.getTime() - span)
  const to = newDue ? Math.min(now, from + span) : s.backTo!.getTime()

  try {
    const { rows, cut } = await indiamartLeads(key, new Date(from), new Date(to), style)
    const items = rows.map(r => parseIndiamart(r))
    const added = await storeEnquiries(source, items, 'pull')
    const report: PullReport = { source, state: 'read', added, read: items.length }
    const times = items.map(e => e.receivedAt.getTime())
    // Enquiries, but none of the time asked for: they read it differently from how it was meant.
    if (!memo.style && items.length && !times.some(t => t >= from - DAY && t <= to + DAY)) throw new EnquiryCallError('range')
    if (!memo.style && !memo.refused && !items.length && !nothingBy) {
      await saveProgress(source, { memo: { ...memo, empty: { ...memo.empty, [asked]: style } } })
      return report
    }
    const next: IndiamartMemo = memo.style || memo.refused || items.length ? { style } : { empty: { ...memo.empty, [asked]: undefined } }
    if (cut && to - from > 60 * MIN) {
      await saveProgress(source, { memo: { ...next, spanMs: Math.round((to - from) / 2) } })
      return report
    }
    if (memo.spanMs && memo.spanMs * 2 < INDIAMART_SPAN_MS) next.spanMs = memo.spanMs * 2
    if (newDue) {
      // One from more than a day ago at the first look: the key is not new, and its older ones can be read right away.
      const ready = !!s.backAfter && s.backAfter.getTime() > now && times.some(t => t < now - DAY)
      await saveProgress(source, { fetchedUntil: new Date(to), memo: { ...next }, ...(ready ? { backAfter: null } : {}) })
    } else {
      const done = from <= backFrom
      await saveProgress(source, { memo: { ...next }, backFrom: done ? null : s.backFrom, backTo: done ? null : new Date(from) })
    }
    return report
  } catch (e) {
    if (e instanceof EnquiryCallError && e.problem === 'range') {
      const refused = { refused: style, spanMs: memo.spanMs }
      if (memo.refused && !memo.style) return failed(s, source, e, refused)
      await saveProgress(source, { memo: refused })
      return { source, state: 'waiting', added: [], read: 0, nextAt: new Date(now + INDIAMART_GAP_MS) }
    }
    return failed(s, source, e)
  }
}

// ── TradeIndia ───────────────────────────────────────────────────────────────

/** Days read in one run, new ones first; the rest waits for the next run. */
const DAYS_A_RUN = 6
const PAGES_A_DAY = 50

export async function pullTradeindia(keys: TradeindiaKeys, opts: { force?: boolean; now?: () => number; pauseMs?: number } = {}): Promise<PullReport> {
  const source = 'tradeindia'
  const now = (opts.now ?? Date.now)()
  const before = await sourceState(source)
  const s = await claimCall(source, opts.force ? MIN : TRADEINDIA_GAP_MS, opts.force)
  if (!s) return { source, state: 'waiting', added: [], read: 0, nextAt: nextAllowed(before, opts.force ? MIN : TRADEINDIA_GAP_MS) }
  const wait = () => new Promise(r => setTimeout(r, opts.pauseMs ?? 1000))

  const today = istDay(new Date(now))
  const added: string[] = []
  let read = 0
  let calls = 0
  const readDay = async (day: string) => {
    let first = ''
    for (let page = 1; page <= PAGES_A_DAY; page++) {
      if (calls++) await wait()
      const items = (await tradeindiaLeads(keys, day, page)).map(r => parseTradeindia(r))
      // The same page again: they don't take the page number.
      if (page > 1 && items[0]?.externalId === first) return
      first = items[0]?.externalId ?? ''
      added.push(...(await storeEnquiries(source, items, 'pull')))
      read += items.length
      if (items.length < TRADEINDIA_PAGE) return
    }
  }

  try {
    // Yesterday again each time: an enquiry can reach their list late.
    let day = istDay(new Date((s.fetchedUntil?.getTime() ?? now) - DAY))
    let days = 0
    for (; day <= today && days < DAYS_A_RUN; day = nextDay(day), days++) {
      await readDay(day)
      const end = istMidnight(nextDay(day)).getTime()
      await saveProgress(source, { fetchedUntil: new Date(Math.min(now, end)) })
    }
    const back = s.backTo && s.backFrom ? { from: istDay(s.backFrom), to: istDay(s.backTo) } : null
    let left = back?.to ?? ''
    for (; back && day > today && days < DAYS_A_RUN && left > back.from; days++) {
      left = istDay(new Date(istMidnight(left).getTime() - 1))
      await readDay(left)
      const done = left <= back.from
      await saveProgress(source, { backFrom: done ? null : s.backFrom, backTo: done ? null : istMidnight(left) })
    }
    return { source, state: 'read', added, read }
  } catch (e) {
    return failed(s, source, e, undefined, { added, read })
  }
}
