// @vitest-environment node
//
// DB-backed (jeffi_test tier): connecting a source with the store's own access, and the public addresses IndiaMART and
// JustDial call. The secret in the address is the only proof, so a wrong one finds nothing there.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { API_DB_ENABLED, requireTestDb } from '../db/harness'
import { endPool } from '../db/helpers'

// Made up for this test.
process.env.SOCIAL_TOKEN_ENC_KEY = '0f'.repeat(32)

const h = vi.hoisted(() => ({ calls: [] as URL[], answer: null as null | (() => Response), storeFails: false }))
vi.mock('@/lib/shared/mail-audit', () => ({ sendAuditedMail: async () => ({ messageId: 'test' }) }))
vi.mock('@/lib/enquiries/store', async importOriginal => {
  const real = await importOriginal<typeof import('@/lib/enquiries/store')>()
  return {
    ...real,
    storeEnquiries: (...a: Parameters<typeof real.storeEnquiries>) =>
      h.storeFails ? Promise.reject(Object.assign(new Error(`insert failed: ${JSON.stringify(a[1])}`), { code: '57P01' })) : real.storeEnquiries(...a),
  }
})

const KEY = 'mKTestKeyNotReal=='
const LEAD = {
  CODE: 200,
  STATUS: 'SUCCESS',
  RESPONSE: { UNIQUE_QUERY_ID: '2000000001', QUERY_TYPE: 'W', QUERY_TIME: '2026-12-26 12:47:25', SENDER_NAME: 'Test Buyer', SENDER_MOBILE: '+91-9000000001', SENDER_COUNTRY_ISO: 'IN', QUERY_PRODUCT_NAME: 'Pallet Truck', SOMETHING_NEW: 'x' },
}
const DIAL = 'leadid=JD1001&leadtype=category&prefix=Mr&name=Test%20Buyer&mobile=9999999999&email=buyer@example.com&date=2026-12-22&time=14:05:09&category=Pallet%20Truck%20Dealers&city=Noida&area=Sector%2063'

describe.skipIf(!API_DB_ENABLED)('connected enquiry sources (real DB)', () => {
  let db: typeof import('@/lib/shared/db')
  let connection: typeof import('@/lib/enquiries/connection')
  let receive: typeof import('@/lib/enquiries/receive')
  let creds: typeof import('@/lib/enquiries/creds')
  let pull: typeof import('@/lib/enquiries/pull')

  const post = (source: string, secret: string, body: string, type = 'application/json', host = 'jeffistores.in') =>
    receive.receiveEnquiry(source, secret, new Request(`https://${host}/api/webhooks/enquiries/${source}/${secret}`, { method: 'POST', headers: { host, 'content-type': type }, body }))
  const get = (source: string, secret: string, query = '', host = 'jeffistores.in') => receive.receiveEnquiry(source, secret, new Request(`https://${host}/api/webhooks/enquiries/${source}/${secret}?${query}`, { headers: { host } }))
  const secretOf = async (source: 'indiamart' | 'justdial') => (await creds.enquiryCreds(source))!.token!
  const rows = () => db.queryMany<any>(`SELECT * FROM channel_enquiries ORDER BY external_id`)

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    connection = await import('@/lib/enquiries/connection')
    receive = await import('@/lib/enquiries/receive')
    creds = await import('@/lib/enquiries/creds')
    pull = await import('@/lib/enquiries/pull')
    vi.stubGlobal('fetch', async (url: string | URL) => {
      h.calls.push(new URL(String(url)))
      return h.answer?.() ?? new Response(JSON.stringify({ CODE: 204, STATUS: 'SUCCESS', RESPONSE: [] }))
    })
  })
  beforeEach(async () => {
    h.calls.length = 0
    h.answer = null
    h.storeFails = false
    await db.query(`DELETE FROM channel_enquiries`)
    await db.query(`DELETE FROM channel_enquiry_sources`)
    await db.query(`DELETE FROM tenant_integration_credentials WHERE provider LIKE '%_leads'`)
  })
  afterAll(async () => {
    vi.unstubAllGlobals()
    await db.query(`DELETE FROM channel_enquiries`)
    await db.query(`DELETE FROM channel_enquiry_sources`)
    await db.query(`DELETE FROM tenant_integration_credentials WHERE provider LIKE '%_leads'`)
    await db.query(`DELETE FROM admin_notifications WHERE type = 'channel_enquiry'`)
    await endPool()
  })

  describe('connecting', () => {
    it('makes the address IndiaMART calls without asking for a key', async () => {
      const saved = await connection.saveSource('indiamart', {})
      expect(saved).toEqual({ ok: true, created: true, test: null })
      expect(h.calls).toHaveLength(0)
      const s = await connection.sourceStatus('indiamart', true)
      expect(s).toMatchObject({ connected: true, oldAddressUntil: null, problem: null, fields: [{ key: 'crm_key', secret: true, optional: true, set: false, value: null }] })
      expect(s.address).toMatch(/\/api\/webhooks\/enquiries\/indiamart\/[\w-]{43}$/)
      // The address is a key: whoever may only read does not see it.
      expect((await connection.sourceStatus('indiamart', false)).address).toBeNull()
    })

    it('tries a new key at once, never shows it, and keeps it encrypted', async () => {
      h.answer = () => new Response(JSON.stringify({ CODE: 200, STATUS: 'SUCCESS', TOTAL_RECORDS: 1, RESPONSE: [LEAD.RESPONSE] }))
      const saved = await connection.saveSource('indiamart', { crm_key: ` ${KEY} ` })
      expect(saved).toMatchObject({ ok: true, test: { state: 'read', read: 1, added: 1, problem: null } })
      expect(h.calls[0].searchParams.get('glusr_crm_key')).toBe(KEY)
      // The sample lead has a fixed date: it counts as this week's whenever the test runs.
      await db.query(`UPDATE channel_enquiries SET received_at = now()`)
      const s = await connection.sourceStatus('indiamart', true)
      expect(s.fields[0]).toMatchObject({ set: true, value: null })
      expect(s.counts).toEqual({ total: 1, fresh: 0, week: 1 })
      expect(JSON.stringify(s)).not.toContain(KEY)
      const kept = await db.queryMany(`SELECT * FROM tenant_integration_credentials WHERE provider = 'indiamart_leads'`)
      expect(kept).toHaveLength(1)
      expect(JSON.stringify(kept)).not.toContain(KEY)
      expect(JSON.stringify(kept)).not.toContain(await secretOf('indiamart'))
    })

    it('keeps what is there when a field stays blank, and does not call the site for it', async () => {
      await connection.saveSource('indiamart', { crm_key: KEY })
      const address = await secretOf('indiamart')
      h.calls.length = 0
      expect(await connection.saveSource('indiamart', { crm_key: '' })).toMatchObject({ ok: true, created: false, test: null })
      expect(h.calls).toHaveLength(0)
      expect(await creds.enquiryCreds('indiamart')).toMatchObject({ fields: { crm_key: KEY }, token: address })
    })

    it('says which values of TradeIndia are missing', async () => {
      expect(await connection.saveSource('tradeindia', { userid: '1001' })).toEqual({ ok: false, missing: ['profile_id', 'key'] })
      expect((await connection.sourceStatus('tradeindia', true)).connected).toBe(false)
    })

    it('shows the ids of TradeIndia but not its key, and has no address for it', async () => {
      // Their side is down: one call, not six days a second apart.
      h.answer = () => new Response('', { status: 503 })
      await connection.saveSource('tradeindia', { userid: '1001', profile_id: '2002', key: KEY })
      const s = await connection.sourceStatus('tradeindia', true)
      expect(s.address).toBeNull()
      expect(s.fields.map(f => [f.key, f.set, f.value])).toEqual([
        ['userid', true, '1001'],
        ['profile_id', true, '2002'],
        ['key', true, null],
      ])
    })

    it('shows what is wrong with a key until a call works again', async () => {
      h.answer = () => new Response(JSON.stringify({ CODE: 401, STATUS: 'FAILURE', MESSAGE: 'Key expired' }), { status: 401 })
      expect(await connection.saveSource('indiamart', { crm_key: KEY })).toMatchObject({ test: { state: 'failed', problem: 'key', said: 'Key expired' } })
      expect((await connection.sourceStatus('indiamart', true)).problem).toMatchObject({ code: 'key', said: 'Key expired' })
      h.answer = () => new Response(JSON.stringify({ CODE: 200, RESPONSE: [LEAD.RESPONSE] }))
      expect(await connection.saveSource('indiamart', { crm_key: 'another-test-key' })).toMatchObject({ test: { state: 'read' } })
      expect((await connection.sourceStatus('indiamart', true)).problem).toBeNull()
    })

    it('tells the setup guide where the sites stand', async () => {
      const { buildContext, RESOLVERS } = await import('@/lib/setup-guide/status')
      const step = async () => RESOLVERS.enquiries(await buildContext(null))
      expect((await step()).status).toBe('todo')
      await connection.saveSource('justdial', {})
      expect(await step()).toEqual({ status: 'in_progress', detail: 'JustDial: waiting for the first enquiry' })
      h.answer = () => new Response(JSON.stringify({ CODE: 401, STATUS: 'FAILURE', MESSAGE: 'Key expired' }), { status: 401 })
      await connection.saveSource('indiamart', { crm_key: KEY })
      expect((await step()).status).toBe('needs_attention')
      await db.query(`UPDATE channel_enquiry_sources SET last_error = NULL`)
      expect((await get('justdial', await secretOf('justdial'), DIAL)).status).toBe(200)
      expect(await step()).toEqual({ status: 'done', detail: 'JustDial' })
    })

    it('has nothing to try at JustDial, or without a key', async () => {
      await connection.saveSource('justdial', {})
      await connection.saveSource('indiamart', {})
      expect(await connection.testSource('justdial')).toBeNull()
      expect(await connection.testSource('indiamart')).toBeNull()
    })
  })

  describe('receiving', () => {
    beforeEach(async () => {
      await connection.saveSource('indiamart', {})
      await connection.saveSource('justdial', {})
      await db.query(`UPDATE channel_enquiry_sources SET connected_at = '2026-12-01'`)
    })

    it('stores what IndiaMART pushes, once, with everything it said', async () => {
      const secret = await secretOf('indiamart')
      const res = await post('indiamart', secret, JSON.stringify(LEAD))
      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({ code: 200, status: 'SUCCESS' })
      expect((await post('indiamart', secret, JSON.stringify(LEAD))).status).toBe(200)
      const all = await rows()
      expect(all).toHaveLength(1)
      expect(all[0]).toMatchObject({ source: 'indiamart', external_id: '2000000001', via: 'push', quiet: false, buyer_name: 'Test Buyer', phone_key: '9000000001', raw: { SOMETHING_NEW: 'x' } })
      expect(all[0].received_at.toISOString()).toBe('2026-12-26T07:17:25.000Z')
      expect((await connection.sourceStatus('indiamart', true)).lastPushAt).not.toBeNull()
    })

    it('knows an enquiry again that the pull brings after the push', async () => {
      await post('indiamart', await secretOf('indiamart'), JSON.stringify(LEAD))
      h.answer = () => new Response(JSON.stringify({ CODE: 200, RESPONSE: [LEAD.RESPONSE, { ...LEAD.RESPONSE, UNIQUE_QUERY_ID: '2000000002' }] }))
      const r = await pull.pullIndiamart(KEY)
      expect(r).toMatchObject({ read: 2 })
      expect(r.added).toHaveLength(1)
      expect((await rows()).map(e => [e.external_id, e.via])).toEqual([
        ['2000000001', 'push'],
        ['2000000002', 'pull'],
      ])
    })

    it('takes a JustDial enquiry from the address, a form or JSON, and answers RECEIVED', async () => {
      const secret = await secretOf('justdial')
      for (const [i, send] of [
        () => get('justdial', secret, DIAL),
        () => post('justdial', secret, DIAL.replace('JD1001', 'JD1002'), 'application/x-www-form-urlencoded'),
        () => post('justdial', secret, JSON.stringify(Object.fromEntries(new URLSearchParams(DIAL.replace('JD1001', 'JD1003'))))),
        // Again, as after a time-out of theirs.
        () => get('justdial', secret, DIAL),
      ].entries()) {
        const res = await send()
        expect(res.status, String(i)).toBe(200)
        expect(await res.text()).toBe('RECEIVED')
      }
      const all = await rows()
      expect(all.map(e => e.external_id)).toEqual(['JD1001', 'JD1002', 'JD1003'])
      expect(all[1]).toMatchObject({ buyer_name: 'Mr Test Buyer', buyer_city: 'Noida', category_name: 'Pallet Truck Dealers', buyer_email: 'buyer@example.com' })
    })

    it('has nothing at a wrong address: secret, source, store', async () => {
      const secret = await secretOf('indiamart')
      const wrong = [
        await post('indiamart', `${secret}x`, JSON.stringify(LEAD)),
        await post('indiamart', secret.toLowerCase(), JSON.stringify(LEAD)),
        // Right secret, other site.
        await post('justdial', secret, JSON.stringify(LEAD)),
        await post('tradeindia', secret, JSON.stringify(LEAD)),
        await post('somewhere', secret, JSON.stringify(LEAD)),
        await post('indiamart', secret, JSON.stringify(LEAD), 'application/json', 'nosuchstore.jeffistores.in'),
      ]
      for (const res of wrong) {
        expect(res.status).toBe(404)
        expect(await res.text()).toBe('Not found')
      }
      expect(await rows()).toHaveLength(0)
    })

    it('takes nothing that is too large or no enquiry', async () => {
      const secret = await secretOf('indiamart')
      expect((await post('indiamart', secret, JSON.stringify({ RESPONSE: { ...LEAD.RESPONSE, QUERY_MESSAGE: 'x'.repeat(70_000) } }))).status).toBe(413)
      expect((await post('indiamart', secret, 'not json at all')).status).toBe(400)
      // Opened in a browser, or a test without an enquiry.
      expect((await get('indiamart', secret)).status).toBe(200)
      expect((await post('indiamart', secret, JSON.stringify({ CODE: 200, STATUS: 'SUCCESS', RESPONSE: {} }))).status).toBe(200)
      expect(await rows()).toHaveLength(0)
    })

    it('asks to be sent the enquiry again when it could not be stored, with no buyer in the log', async () => {
      const log = vi.spyOn(console, 'error').mockImplementation(() => {})
      h.storeFails = true
      expect((await post('indiamart', await secretOf('indiamart'), JSON.stringify(LEAD))).status).toBe(503)
      const said = JSON.stringify(log.mock.calls)
      log.mockRestore()
      expect(said).toContain('57P01')
      expect(said).not.toMatch(/Test Buyer|9000000001/)
    })

    it('goes on at the old address for a week after a new one is made, unless it is to stop', async () => {
      const first = await secretOf('justdial')
      expect(await connection.newAddress('justdial', true)).toBe(true)
      const second = await secretOf('justdial')
      expect(second).not.toBe(first)
      expect((await get('justdial', first, DIAL)).status).toBe(200)
      expect((await get('justdial', second, DIAL)).status).toBe(200)
      const s = await connection.sourceStatus('justdial', true)
      expect(Date.parse(s.oldAddressUntil!) - Date.now()).toBeGreaterThan(6.9 * 86_400_000)
      expect(creds.addressValid(first, await creds.enquiryCreds('justdial'), Date.now() + 8 * 86_400_000)).toBe(false)
      await connection.newAddress('justdial', false)
      expect((await get('justdial', second, DIAL)).status).toBe(404)
      expect((await get('justdial', await secretOf('justdial'), DIAL)).status).toBe(200)
    })

    it('stops at once when the source is disconnected; what came in stays', async () => {
      const secret = await secretOf('indiamart')
      await post('indiamart', secret, JSON.stringify(LEAD))
      await connection.disconnectSource('indiamart')
      expect((await post('indiamart', secret, JSON.stringify({ RESPONSE: { ...LEAD.RESPONSE, UNIQUE_QUERY_ID: '3' } }))).status).toBe(404)
      expect(await rows()).toHaveLength(1)
      const s = await connection.sourceStatus('indiamart', true)
      expect(s).toMatchObject({ connected: false, address: null, counts: { total: 1 } })
      expect(await connection.newAddress('indiamart', true)).toBe(false)
    })
  })
})
