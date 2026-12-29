// @vitest-environment node
//
// DB-backed (jeffi_test tier): reading enquiries at IndiaMART and TradeIndia with the seller's key, within their limits and
// without losing any: a call that fails leaves the place where it stood. The sites themselves are stood in for.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { API_DB_ENABLED, requireTestDb } from '../db/harness'
import { endPool } from '../db/helpers'

vi.mock('@/lib/shared/mail-audit', () => ({ sendAuditedMail: async () => ({ messageId: 'test' }) }))

const MIN = 60_000
const DAY = 86_400_000
const KEY = 'mKTestKeyNotReal=='

const h = vi.hoisted(() => ({ calls: [] as URL[], answer: (_: URL): Response => new Response('') }))

const reply = (body: unknown, status = 200) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status })
const leads = (rows: Record<string, unknown>[], total = rows.length) => reply({ CODE: 200, STATUS: 'SUCCESS', MESSAGE: '', TOTAL_RECORDS: total, RESPONSE: rows })
const none = () => reply({ CODE: 204, STATUS: 'SUCCESS', MESSAGE: 'There are no leads in the given time duration.', TOTAL_RECORDS: 0, RESPONSE: [] }, 200)

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** The instant of a time as it stood in a request, in either form. */
const asked = (v: string | null) => {
  const m = v!.match(/^(\d{2})-([A-Za-z]{3}|\d{2})-(\d{4})(\d{2}):(\d{2}):(\d{2})$/)!
  const month = Number.isNaN(Number(m[2])) ? MONTHS.indexOf(m[2]) : Number(m[2]) - 1
  return Date.UTC(+m[3], month, +m[1], +m[4], +m[5], +m[6]) - 330 * MIN
}
/** An instant as the sites write it, in Indian time. */
const indian = (t: number) => new Date(t + 330 * MIN).toISOString().slice(0, 19).replace('T', ' ')
const styleOf = (u: URL) => (/^\d{2}-[A-Z][a-z]{2}-/.test(u.searchParams.get('start_time')!) ? 'month' : 'digits')
const start = (u: URL) => asked(u.searchParams.get('start_time'))
const end = (u: URL) => asked(u.searchParams.get('end_time'))

describe.skipIf(!API_DB_ENABLED)('reading enquiries with the seller key (real DB)', () => {
  let db: typeof import('@/lib/shared/db')
  let pull: typeof import('@/lib/enquiries/pull')
  let state: typeof import('@/lib/enquiries/state')

  const mart = (force = false, now?: number) => pull.pullIndiamart(KEY, { force, now: now ? () => now : undefined })
  const india = (over: { force?: boolean; now?: number } = {}) =>
    pull.pullTradeindia({ userid: '1001', profile_id: '2002', key: KEY }, { force: over.force, now: over.now ? () => over.now! : undefined, pauseMs: 0 })
  /** Lets the five minutes between two calls pass. */
  const later = () => db.query(`UPDATE channel_enquiry_sources SET last_call_at = NULL, pause_until = NULL`)
  const at = async (source: 'indiamart' | 'tradeindia') => (await state.sourceState(source))!
  const lead = (id: string, t: number, over: Record<string, unknown> = {}) => ({ UNIQUE_QUERY_ID: id, QUERY_TYPE: 'W', QUERY_TIME: indian(t), SENDER_NAME: 'Test Buyer', SENDER_MOBILE: '+91-9000000001', SENDER_COUNTRY_ISO: 'IN', ...over })
  const rfi = (id: number, day: string, over: Record<string, unknown> = {}) => ({ rfi_id: id, sender_name: 'Test Buyer', sender_mobile: '+919000000001', product_name: 'Pallet Truck', generated_date: day, generated_time: '10:00:00', ...over })
  const stored = () => db.queryMany<any>(`SELECT source, external_id, quiet, received_at FROM channel_enquiries ORDER BY external_id`)

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    pull = await import('@/lib/enquiries/pull')
    state = await import('@/lib/enquiries/state')
    vi.stubGlobal('fetch', async (url: string | URL) => {
      const u = new URL(String(url))
      h.calls.push(u)
      return h.answer(u)
    })
  })
  beforeEach(async () => {
    h.calls.length = 0
    h.answer = none
    await db.query(`DELETE FROM channel_enquiries`)
    await db.query(`DELETE FROM channel_enquiry_sources`)
  })
  afterAll(async () => {
    vi.unstubAllGlobals()
    await db.query(`DELETE FROM channel_enquiries`)
    await db.query(`DELETE FROM channel_enquiry_sources`)
    await endPool()
  })

  describe('IndiaMART', () => {
    beforeEach(() => state.startSource('indiamart', pull.backWindow('indiamart')))

    it('asks for the last seven days first, and not for more', async () => {
      const t = Date.now()
      h.answer = () => leads([lead('A1', t - 3 * MIN), lead('A2', t - 2 * DAY)])
      const r = await mart()
      expect(r).toMatchObject({ state: 'read', read: 2 })
      expect(r.added).toHaveLength(2)
      expect(h.calls).toHaveLength(1)
      const u = h.calls[0]
      expect(u.origin + u.pathname).toBe('https://mapi.indiamart.com/wservce/crm/crmListing/v2/')
      expect(u.searchParams.get('glusr_crm_key')).toBe(KEY)
      expect(end(u) - start(u)).toBe(7 * DAY - MIN)
      expect(Math.abs(end(u) - t)).toBeLessThan(5000)
      const s = await at('indiamart')
      expect(Math.abs(s.fetchedUntil!.getTime() - t)).toBeLessThan(5000)
      expect(s.memo.style).toBe('month')
      // Both are older than the connection: they wait for nobody.
      expect((await stored()).map(e => e.quiet)).toEqual([true, true])
    })

    it('goes on from five minutes before the last end, and is not due again for nine minutes', async () => {
      h.answer = () => leads([lead('B1', Date.now() - MIN)])
      await mart()
      await later()
      expect(await mart()).toMatchObject({ state: 'idle' })
      const before = (await at('indiamart')).fetchedUntil!.getTime()
      await mart(false, Date.now() + 10 * MIN)
      expect(h.calls).toHaveLength(2)
      expect(Math.abs(start(h.calls[1]) - (before - 5 * MIN))).toBeLessThan(1000)
      // The one in the overlap is there already.
      expect(await stored()).toHaveLength(1)
    })

    it('is never called twice in five minutes, not even by hand', async () => {
      h.answer = () => leads([lead('C1', Date.now())])
      await mart()
      const again = await mart(true)
      expect(again.state).toBe('waiting')
      expect(again.nextAt!.getTime() - Date.now()).toBeGreaterThan(4 * MIN)
      expect(h.calls).toHaveLength(1)
    })

    it('asks in the other time format before it believes there is nothing', async () => {
      await mart()
      expect(styleOf(h.calls[0])).toBe('month')
      expect((await at('indiamart')).fetchedUntil).toBeNull()
      await later()
      await mart()
      expect(styleOf(h.calls[1])).toBe('digits')
      const s = await at('indiamart')
      expect(s.fetchedUntil).not.toBeNull()
      expect(s.lastError).toBeNull()
    })

    it('keeps the format that is taken when the other one is refused', async () => {
      h.answer = u => (styleOf(u) === 'month' ? reply({ CODE: 400, STATUS: 'FAILURE', MESSAGE: 'Invalid start date' }, 400) : leads([lead('D1', Date.now())]))
      expect(await mart()).toMatchObject({ state: 'waiting' })
      await later()
      expect(await mart()).toMatchObject({ state: 'read', read: 1 })
      await later()
      await mart(true)
      expect(h.calls.map(styleOf)).toEqual(['month', 'digits', 'digits'])
    })

    it('says so when both formats are refused', async () => {
      h.answer = () => reply({ CODE: 400, STATUS: 'FAILURE', MESSAGE: 'Dates are not in the right format' }, 400)
      await mart()
      await later()
      expect(await mart()).toMatchObject({ state: 'failed', problem: 'range', said: 'Dates are not in the right format' })
      expect((await at('indiamart')).lastError).toBe('range')
    })

    it('loses nothing when a call fails: the next one asks from the same place', async () => {
      const t = Date.now()
      h.answer = () => leads([lead('E1', t)])
      await mart()
      const place = (await at('indiamart')).fetchedUntil!.getTime()
      h.answer = () => reply({ CODE: 500, STATUS: 'FAILURE', MESSAGE: 'Try after some time' }, 500)
      await later()
      expect(await mart(false, t + 20 * MIN)).toMatchObject({ state: 'failed', problem: 'down' })
      expect((await at('indiamart')).fetchedUntil!.getTime()).toBe(place)
      await later()
      h.answer = () => leads([lead('E2', t + 3 * 60 * MIN)])
      await mart(false, t + 2 * DAY)
      expect(Math.abs(start(h.calls[2]) - (place - 5 * MIN))).toBeLessThan(1000)
      expect((await at('indiamart')).lastError).toBeNull()
      expect(await stored()).toHaveLength(2)
    })

    it('catches up in steps of seven days after a long time away', async () => {
      const t = Date.now()
      h.answer = () => leads([lead('F1', t)])
      await mart()
      const place = (await at('indiamart')).fetchedUntil!.getTime()
      await later()
      await mart(false, t + 20 * DAY)
      expect(end(h.calls[1]) - start(h.calls[1])).toBe(7 * DAY - MIN)
      expect(Math.abs(start(h.calls[1]) - (place - 5 * MIN))).toBeLessThan(1000)
      expect(Math.abs((await at('indiamart')).fetchedUntil!.getTime() - end(h.calls[1]))).toBeLessThan(1000)
    })

    it('names a refused key, waits an hour with it, and tries a new one by hand', async () => {
      h.answer = () => reply({ CODE: 401, STATUS: 'FAILURE', MESSAGE: `The key ${KEY} is not valid or has expired` }, 401)
      const r = await mart()
      expect(r).toMatchObject({ state: 'failed', problem: 'key', first: true })
      // The key is in no text that is kept or shown.
      expect(r.said).toBe('The key … is not valid or has expired')
      expect(JSON.stringify(await db.queryMany(`SELECT * FROM channel_enquiry_sources`))).not.toContain(KEY)
      await db.query(`UPDATE channel_enquiry_sources SET last_call_at = NULL`)
      expect(await mart()).toMatchObject({ state: 'waiting' })
      expect(h.calls).toHaveLength(1)
      expect(await mart(true)).toMatchObject({ problem: 'key', first: false })
      expect(h.calls).toHaveLength(2)
    })

    it('leaves the site alone for a quarter of an hour when it was asked too often, also by hand', async () => {
      h.answer = () => reply({ CODE: 429, STATUS: 'FAILURE', MESSAGE: 'It is advised to hit this API once in every 5 minutes' }, 429)
      expect(await mart()).toMatchObject({ state: 'failed', problem: 'too_often' })
      await db.query(`UPDATE channel_enquiry_sources SET last_call_at = NULL`)
      const r = await mart(true)
      expect(r.state).toBe('waiting')
      expect(r.nextAt!.getTime() - Date.now()).toBeGreaterThan(14 * MIN)
      expect(h.calls).toHaveLength(1)
    })

    it('reads the older ones a day after the key was made, newest first, back to a year', async () => {
      const t = Date.now()
      h.answer = () => leads([lead('G1', t)])
      await mart()
      const s0 = await at('indiamart')
      expect(s0.backAfter!.getTime() - t).toBeGreaterThan(24 * 60 * MIN)
      await later()
      expect((await mart()).state).toBe('idle')
      await db.query(`UPDATE channel_enquiry_sources SET back_after = now() - interval '1 minute', last_call_at = NULL`)
      h.answer = u => leads([lead('G2', start(u) + MIN)])
      expect(await mart()).toMatchObject({ state: 'read', read: 1 })
      const u = h.calls[1]
      expect(Math.abs(end(u) - s0.backTo!.getTime())).toBeLessThan(1000)
      expect(Math.abs((await at('indiamart')).backTo!.getTime() - start(u))).toBeLessThan(1000)
      // The last piece ends the history.
      await db.query(`UPDATE channel_enquiry_sources SET back_from = now() - interval '9 days', back_to = now() - interval '8 days', last_call_at = NULL`)
      h.answer = none
      await mart()
      expect(await at('indiamart')).toMatchObject({ backFrom: null, backTo: null })
      await later()
      expect((await mart()).state).toBe('idle')
    })

    it('asks for smaller pieces when an answer was cut short', async () => {
      const t = Date.now()
      h.answer = () => leads([lead('H1', t)], 400)
      await mart()
      const s = await at('indiamart')
      expect(s.fetchedUntil).toBeNull()
      await later()
      h.answer = u => leads([lead('H2', start(u) + MIN)])
      await mart()
      expect(end(h.calls[1]) - start(h.calls[1])).toBeLessThan(3.6 * DAY)
      // All of that piece came, so the place moves to its end only.
      expect(Math.abs((await at('indiamart')).fetchedUntil!.getTime() - end(h.calls[1]))).toBeLessThan(1000)
    })

    it('reads on from where the old key stopped when a new one is saved', async () => {
      h.answer = () => leads([lead('I1', Date.now())])
      await mart()
      await db.query(`UPDATE channel_enquiry_sources SET fetched_until = now() - interval '10 days', back_from = NULL, back_to = NULL, back_after = NULL, connected_at = now() - interval '40 days', last_error = 'key', pause_until = now() + interval '1 hour'`)
      const old = await at('indiamart')
      await state.startSource('indiamart', pull.backWindow('indiamart'))
      const s = await at('indiamart')
      expect(s.backFrom!.getTime()).toBe(old.fetchedUntil!.getTime())
      expect(s.connectedAt.getTime()).toBe(old.connectedAt.getTime())
      expect(s).toMatchObject({ lastError: null, pauseUntil: null, lastCallAt: null })
    })

    it('does not mistake an unreadable answer for no enquiries', async () => {
      h.answer = () => reply('<html><body>Maintenance</body></html>')
      expect(await mart()).toMatchObject({ state: 'failed', problem: 'answer' })
      expect((await at('indiamart')).fetchedUntil).toBeNull()
    })
  })

  describe('TradeIndia', () => {
    const noon = Date.parse('2026-12-26T06:30:00Z')
    beforeEach(() => state.startSource('tradeindia'))

    it('reads yesterday and today, page by page', async () => {
      h.answer = u => {
        const [day, page] = [u.searchParams.get('from_date')!, Number(u.searchParams.get('page_no'))]
        if (day === '2026-12-26') return reply([rfi(900, '26 December 2026')])
        return page === 1 ? reply(Array.from({ length: 100 }, (_, i) => rfi(100 + i, '25 December 2026'))) : reply([rfi(300, '25 December 2026')])
      }
      const r = await india({ now: noon })
      expect(r).toMatchObject({ state: 'read', read: 102 })
      expect(h.calls.map(u => `${u.searchParams.get('from_date')}/${u.searchParams.get('to_date')}/${u.searchParams.get('page_no')}`)).toEqual(['2026-12-25/2026-12-25/1', '2026-12-25/2026-12-25/2', '2026-12-26/2026-12-26/1'])
      expect(Object.fromEntries(h.calls[0].searchParams)).toMatchObject({ userid: '1001', profile_id: '2002', key: KEY, limit: '100' })
      expect((await at('tradeindia')).fetchedUntil!.getTime()).toBe(noon)
      expect(await stored()).toHaveLength(102)
    })

    it('stops when the site takes no page number', async () => {
      h.answer = () => reply(Array.from({ length: 100 }, (_, i) => rfi(100 + i, '26 December 2026')))
      await india({ now: noon })
      expect(h.calls).toHaveLength(4)
      expect(await stored()).toHaveLength(100)
    })

    it('keeps the days that came in whole when a later one fails, and asks for the rest again', async () => {
      h.answer = u => (u.searchParams.get('from_date') === '2026-12-25' ? reply([rfi(1, '25 December 2026')]) : reply('Bad gateway', 502))
      const r = await india({ now: noon })
      expect(r).toMatchObject({ state: 'failed', problem: 'down', read: 1 })
      expect(r.added).toHaveLength(1)
      expect((await at('tradeindia')).fetchedUntil!.toISOString()).toBe('2026-12-25T18:30:00.000Z')
      h.calls.length = 0
      h.answer = u => (u.searchParams.get('from_date') === '2026-12-26' ? reply([rfi(2, '26 December 2026')]) : reply([rfi(1, '25 December 2026')]))
      await later()
      await india({ now: noon + 2 * 60 * MIN })
      expect(h.calls.map(u => u.searchParams.get('from_date'))).toEqual(['2026-12-25', '2026-12-26'])
      expect(await stored()).toHaveLength(2)
    })

    it('reads "nothing" in each of the ways the site says it', async () => {
      for (const body of ['', '[]', 'No record found', '{"message":"No inquiries found"}']) {
        await later()
        h.answer = () => reply(body)
        expect(await india({ now: noon }), body).toMatchObject({ state: 'read', read: 0 })
      }
    })

    it('tells a missing value from a call too many: both come as 429', async () => {
      h.answer = () => reply({ status: 'error', message: 'Sorry! Please provide all the required parameters.' }, 429)
      expect(await india({ now: noon })).toMatchObject({ problem: 'missing' })
      await later()
      h.answer = () => reply('Too many requests', 429)
      expect(await india({ now: noon })).toMatchObject({ problem: 'too_often' })
    })

    it('says when the answer is a page and not a list', async () => {
      h.answer = () => reply('<html><body>Login</body></html>')
      expect(await india({ now: noon })).toMatchObject({ state: 'failed', problem: 'answer' })
    })

    it('reads the older days backwards, some in each run', async () => {
      await db.query(`UPDATE channel_enquiry_sources SET back_from = '2026-12-19T06:30:00Z', back_to = '2026-12-26T06:30:00Z'`)
      h.answer = () => reply([])
      await india({ now: noon })
      expect(h.calls.map(u => u.searchParams.get('from_date'))).toEqual(['2026-12-25', '2026-12-26', '2026-12-25', '2026-12-24', '2026-12-23', '2026-12-22'])
      h.calls.length = 0
      await later()
      await india({ now: noon })
      expect(h.calls.map(u => u.searchParams.get('from_date'))).toEqual(['2026-12-25', '2026-12-26', '2026-12-21', '2026-12-20', '2026-12-19'])
      expect(await at('tradeindia')).toMatchObject({ backFrom: null, backTo: null })
    })
  })
})
