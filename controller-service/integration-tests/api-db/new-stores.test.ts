// @vitest-environment node
//
// DB-backed (jeffi_test): the counts of Marketing > New stores on real tables, in days of March 2033 that hold nothing
// else. Made up: the ad platforms, the stores' own databases and the mail server.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import crypto from 'crypto'
import { API_DB_ENABLED, requireTestDb } from '../../../packages/store-core/integration-tests/db/harness'
import { endPool } from '../../../packages/store-core/integration-tests/db/helpers'
import { IntegrationNotConnectedError } from '@/lib/integrations/resolve'
import { emptyNumbers, totalOf, type Goal, type Numbers, type Way } from '@controller/lib/marketing/new-stores/model'

const h = vi.hoisted(() => ({ google: vi.fn(), meta: vi.fn(), metaConfig: vi.fn(), tenant: vi.fn(), send: vi.fn() }))
vi.mock('@controller/lib/marketing/google-ads/report', () => ({ loadEcomReport: h.google }))
vi.mock('@controller/lib/marketing/meta-ads/report', () => ({ loadEcomMetaReport: h.meta }))
vi.mock('@/lib/meta-ads/client', () => ({ readMetaAdsConfig: h.metaConfig }))
vi.mock('@controller/lib/provisioning/tenant-admin-pool', () => ({ withTenantAdminPool: h.tenant }))
vi.mock('@/lib/shared/mail-audit', () => ({ sendAuditedMail: h.send }))

describe.skipIf(!API_DB_ENABLED)('New stores (real DB)', () => {
  let cp: any
  let lib: typeof import('@controller/lib/marketing/new-stores/sign-ups') & typeof import('@controller/lib/marketing/new-stores/stores') & typeof import('@controller/lib/marketing/new-stores/reach') &
    typeof import('@controller/lib/marketing/new-stores/numbers') & typeof import('@controller/lib/marketing/new-stores/days') & typeof import('@controller/lib/marketing/new-stores/settings') &
    typeof import('@controller/lib/marketing/new-stores/mail') & typeof import('@controller/lib/marketing/new-stores/products') & typeof import('@controller/lib/marketing/new-stores/view')
  const tag = crypto.randomBytes(3).toString('hex')
  const ACTOR = `apitest-${tag}`
  const mail = (n: string) => `${n}@n-${tag}.example`
  let phones = 0
  const phone = () => `+9198${String((parseInt(tag, 16) + phones++) % 1e8).padStart(8, '0')}`
  const D = (n: number) => `2033-03-${String(n).padStart(2, '0')}`
  const at = (n: number, time = '12:00') => new Date(`${D(n)}T${time}:00+05:30`)
  const q = async (sql: string, params: unknown[] = []) => (await cp.query(sql, params)).rows
  /** Inserts a row; an object goes in as JSON. */
  const add = async (table: string, row: Record<string, unknown>) => {
    const json = (v: unknown) => (v && typeof v === 'object' && !(v instanceof Date) && !Array.isArray(v) ? JSON.stringify(v) : v)
    const cols = Object.keys(row)
    return (await q(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING *`, Object.values(row).map(json)))[0].id as string
  }

  const flow = { id: crypto.randomUUID(), version: crypto.randomUUID() }
  const run = (o: Record<string, unknown> = {}) => add('workflow_runs', { id: crypto.randomUUID(), workflow_id: flow.id, version_id: flow.version, subject_type: 'none', source_ref: `${ACTOR}:${crypto.randomUUID()}`, ...o })
  const owner = (n: string, day: number, o: Record<string, unknown> = {}) => add('owners', { email: mail(n), created_at: at(day), ...o })
  const contact = (o: Record<string, unknown> = {}) => add('outreach_contacts', { program: ACTOR, phone: phone(), source: ACTOR, ...o })
  const call = (contactId: string, day: number, o: Record<string, unknown> = {}) => add('outreach_calls', { contact_id: contactId, status: 'completed', started_at: at(day), ...o })
  const message = (contactId: string, day: number, direction: 'in' | 'out', o: Record<string, unknown> = {}) => add('outreach_messages', { contact_id: contactId, direction, status: 'sent', created_at: at(day), ...o })
  const thread = async (address: string, days: number[], o: Record<string, unknown> = {}) => {
    const id = await add('outreach_mail_threads', { token: crypto.randomUUID(), address, name: 'Shop', country: 'US', zone: 'America/New_York', state: 'sent', run_id: crypto.randomUUID(), run_key: 'mail:1', ...o })
    for (const [step, day] of days.entries()) await add('outreach_mails', { thread_id: id, step: step + 1, subject: 'A store', body: 'Hello', sent_at: at(day) })
    return id
  }
  const preview = async (day: number, o: Record<string, unknown> = {}) => {
    const token = crypto.randomBytes(11).toString('hex')
    await add('store_previews', { token, name: 'Shop', trade: 'clothes', country: 'IN', language: 'en', look: {}, catalog: {}, expires_at: at(30), created_by: ACTOR, created_at: at(day), ...o })
    return `https://ecom.example/store-preview/${token}`
  }
  const campaign = () => add('ecom_campaigns', { name: ACTOR })
  const recipient = (campaignId: string, destination: string, day: number, o: Record<string, unknown> = {}) =>
    add('ecom_campaign_recipients', { campaign_id: campaignId, channel: 'email', destination, status: 'sent', token: crypto.randomUUID(), sent_at: at(day), ...o })
  const store = async (name: string, o: { owner?: string; status?: string; up?: number | null; own?: number; seen?: Date; paid?: number; mode?: string; kind?: string } = {}) => {
    const id = await add('tenants', { slug: `${ACTOR}-${name}`, display_name: name, service_types: ['store'], status: o.status ?? 'active', own_products_at: o.own ? at(o.own) : null, products_seen_at: o.seen ?? null, created_at: at(1) })
    if (o.owner) await add('owner_tenants', { owner_id: o.owner, tenant_id: id })
    if (o.up !== null) await add('provisioning_jobs', { tenant_id: id, status: 'done', updated_at: at(o.up ?? 2) })
    if (o.paid) {
      const sub = await add('billing_subscriptions', { tenant_id: id, razorpay_subscription_id: `sub_${tag}_${name}`, mode: o.mode ?? 'live', status: 'active', is_current: true, amount_paise: 100_000 })
      await add('billing_charges', { tenant_id: id, subscription_id: sub, razorpay_payment_id: `pay_${tag}_${name}`, amount_paise: 100_000, charged_at: at(o.paid), lines: JSON.stringify([{ kind: o.kind ?? 'store_plan', amountPaise: 100_000 }]) })
    }
    return id
  }
  const goal: Goal = { from: D(1), until: D(31), least: 1, planned: 2, best: 3, marks: [{ day: D(10), stores: 1 }] }

  beforeAll(async () => {
    requireTestDb()
    cp = (await import('@/lib/tenant-registry')).controlPlanePool()
    lib = Object.assign({}, ...(await Promise.all([
      import('@controller/lib/marketing/new-stores/sign-ups'), import('@controller/lib/marketing/new-stores/stores'), import('@controller/lib/marketing/new-stores/reach'),
      import('@controller/lib/marketing/new-stores/numbers'), import('@controller/lib/marketing/new-stores/days'), import('@controller/lib/marketing/new-stores/settings'),
      import('@controller/lib/marketing/new-stores/mail'), import('@controller/lib/marketing/new-stores/products'), import('@controller/lib/marketing/new-stores/view'),
    ])))
    await q(`INSERT INTO workflows (id, slug, name) VALUES ($1, $2, 'Apitest')`, [flow.id, ACTOR])
    await q(`INSERT INTO workflow_versions (id, workflow_id, version, graph) VALUES ($1, $2, 1, '{"nodes": [], "edges": []}')`, [flow.version, flow.id])
  })
  const clear = async () => {
    const own = [`%@n-${tag}.example`]
    await q(`DELETE FROM partner_commissions WHERE partner_id IN (SELECT id FROM partners WHERE email LIKE $1)`, own)
    for (const table of ['partners', 'partner_applications', 'controller_users']) await q(`DELETE FROM ${table} WHERE email LIKE $1`, own)
    await q(`DELETE FROM outreach_mail_threads WHERE address LIKE $1`, own)
    await q(`DELETE FROM tenants WHERE slug LIKE $1`, [`${ACTOR}-%`])
    await q(`DELETE FROM store_previews WHERE created_by = $1`, [ACTOR])
    await q(`DELETE FROM showcase_sites WHERE slug LIKE $1`, [`${ACTOR}%`])
    await q(`DELETE FROM owner_attribution WHERE owner_id IN (SELECT id FROM owners WHERE email LIKE $1)`, own)
    await q(`DELETE FROM owners WHERE email LIKE $1`, own)
    await q(`DELETE FROM outreach_contacts WHERE source = $1`, [ACTOR])
    await q(`DELETE FROM outreach_program_state WHERE program = $1`, [ACTOR])
    await q(`DELETE FROM workflow_runs WHERE source_ref LIKE $1`, [`${ACTOR}:%`])
    await q(`DELETE FROM ecom_campaigns WHERE name = $1`, [ACTOR])
    await q(`DELETE FROM ecom_sessions WHERE visitor_key = $1`, [ACTOR])
    await q(`DELETE FROM new_store_days WHERE day BETWEEN '2033-01-01' AND '2033-12-31'`)
    await q(`DELETE FROM new_store_settings`)
  }
  beforeEach(async () => {
    await clear()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
    h.google.mockReset().mockResolvedValue({ kpis: { cost: 0 }, account: { currency_code: 'INR' } })
    h.meta.mockReset().mockResolvedValue({ kpis: { spend: 0 } })
    h.metaConfig.mockReset().mockResolvedValue({ currency: 'INR' })
    h.tenant.mockReset().mockResolvedValue(null)
    h.send.mockReset().mockResolvedValue({ messageId: 'x' })
  })
  afterAll(async () => {
    await clear()
    await q(`DELETE FROM workflows WHERE id = $1`, [flow.id])
    await endPool()
  })

  it('every new owner came one way; our own people and owners of a small site only are left out', async () => {
    const want: Record<string, Way> = {}
    const signUp = async (n: string, way: Way, o: Record<string, unknown> = {}, day = 8) => {
      const id = await owner(n, day, o)
      want[id] = way
      return id
    }
    const friend = await owner('friend', 1)
    await add('partners', { email: mail('friend'), owner_id: friend, partner_type: 'agency', commission_pct: 10, commission_months: 12 })

    const [a, b, c, d, e] = [phone(), phone(), phone(), phone(), phone()]
    const sent = await signUp('sent', 'partners', { phone: a })
    await add('owner_referrals', { referred_owner_id: sent, referrer_owner_id: friend, ref: 'x', source: 'code' })
    await call(await contact({ phone: a }), 7)
    await signUp('called', 'calls', { phone: b })
    await call(await contact({ phone: b }), 7)
    await signUp('called-later', 'own', { phone: c })
    await call(await contact({ phone: c }), 9)
    await signUp('wrote', 'whatsapp', { phone: d })
    await message(await contact({ phone: d }), 7, 'in')
    await signUp('only-noted', 'own', { phone: e })
    await message(await contact({ phone: e }), 7, 'out', { status: 'captured' })
    await signUp('Mailed', 'emails')
    await thread(mail('mailed'), [7])
    await signUp('mailed-later', 'own')
    await thread(mail('mailed-later'), [9])
    await signUp('on-the-list', 'known')
    await recipient(await campaign(), mail('on-the-list'), 7)
    await q(`INSERT INTO owner_attribution (owner_id, gclid) VALUES ($1, 'x')`, [await signUp('ad', 'ads')])
    await q(`INSERT INTO owner_attribution (owner_id, utm) VALUES ($1, '{"source": "facebook", "medium": "cpc"}')`, [await signUp('ad-2', 'ads')])
    await q(`INSERT INTO owner_attribution (owner_id, utm) VALUES ($1, '{"source": "google", "medium": "organic"}')`, [await signUp('searched', 'own')])
    await thread(mail('someone-else'), [6], { preview_url: await preview(6, { taken_by: await signUp('took-mailed', 'emails'), taken_at: at(8) }) })
    await preview(6, { source: 'contact', source_ref: 'x', taken_by: await signUp('took-called', 'calls'), taken_at: at(8) })
    await preview(6, { taken_by: await signUp('took-shown', 'known'), taken_at: at(8) })

    await owner('ours', 8)
    await add('controller_users', { email: mail('ours'), role: 'support', status: 'active' })
    await add('showcase_sites', { owner_id: await owner('small-site', 8), slug: `${ACTOR}a` })
    const both = await signUp('small-site-and-store', 'own')
    await add('showcase_sites', { owner_id: both, slug: `${ACTOR}b` })
    await add('onboarding_drafts', { owner_id: both })
    await owner('before', 6)
    await owner('after', 11)

    expect(new Set(await lib.newOwners({ from: D(7), to: D(10) }))).toEqual(new Set(Object.keys(want)))
    expect(Object.fromEntries(await lib.waysOf([...Object.keys(want), null]))).toEqual(want)
  })

  it('a store counts from the day it has a product of its own and a paid plan', async () => {
    const ours = await owner('boss', 1)
    await add('controller_users', { email: mail('boss'), role: 'support', status: 'active' })
    const ids = {
      full: await store('full', { owner: await owner('full', 1), own: 5, paid: 8 }),
      late: await store('late', { own: 25, paid: 8 }),
      samples: await store('samples', { paid: 8 }),
      looked: await store('looked', { seen: new Date() }),
      test: await store('test', { own: 5, paid: 8, mode: 'test' }),
      design: await store('design', { own: 5, paid: 8, kind: 'store_design' }),
      gone: await store('gone', { own: 5, paid: 6, status: 'suspended' }),
      building: await store('building', { own: 5, status: 'provisioning', up: null }),
      ours: await store('ours', { owner: ours, own: 5, paid: 8 }),
    }
    const all = await lib.loadStores()
    const of = (id: string) => all.find(s => s.id === id)
    expect(of(ids.full)).toMatchObject({ active: true, liveDay: D(5), paidDay: D(8), unseen: false })
    expect(of(ids.samples)).toMatchObject({ liveDay: null, paidDay: D(8), unseen: true })
    expect([of(ids.looked)?.unseen, of(ids.test)?.paidDay, of(ids.design)?.paidDay, of(ids.building)?.liveDay]).toEqual([false, null, null, null])
    expect(of(ids.ours)).toBeUndefined()

    const mine = all.filter(s => Object.values(ids).includes(s.id))
    expect(lib.countStores(mine, goal, D(7))).toEqual({ stores: 0, left: 1 })
    expect(lib.countStores(mine, goal, D(20))).toEqual({ stores: 1, left: 1 })
    expect(lib.countStores(mine, goal, D(31))).toEqual({ stores: 2, left: 1 })
    expect(lib.countStores(mine, { from: D(9), until: D(31) }, D(31))).toEqual({ stores: 1, left: 0 })
  })

  const reach = async (from: number, to = from) => {
    const n = emptyNumbers()
    await lib.addReach(n, { from: D(from), to: D(to) })
    return n
  }

  it('reach: a person counts once, on the day it first happened, and our own tries never', async () => {
    const a = await contact()
    await call(a, 7, { status: 'no_answer' })
    await call(a, 8, { answered_at: at(8) })
    await call(await contact(), 8, { status: 'failed' })
    await call(await contact(), 8, { status: 'voicemail', answered_at: at(8) })
    await call(await contact({ kind: 'shopper' }), 8, { answered_at: at(8) })
    await call(await contact(), 8, { answered_at: at(8), workflow_run_id: await run({ is_test: true }) })
    const tester = phone()
    await add('outreach_program_state', { program: ACTOR, test_numbers: [tester] })
    await call(await contact({ phone: tester }), 8, { answered_at: at(8) })
    await call(await contact(), 8, { direction: 'inbound', answered_at: at(8) })
    await message(a, 8, 'out')
    await message(a, 9, 'in')
    await message(await contact(), 8, 'out', { status: 'failed' })

    await thread(mail('one'), [8, 9], { replied_at: at(9), preview_url: await preview(7, { first_opened_at: at(9), source: 'shop_list', source_ref: 'x' }) })
    await thread(mail('two'), [8], { is_test: true })
    await preview(8, { source: 'contact', source_ref: 'x' })
    await preview(8, { first_opened_at: at(8, '23:59') })
    const c = await campaign()
    await recipient(c, mail('three'), 7)
    await recipient(c, mail('Three'), 9, { step: 2, clicked_at: at(9) })
    await recipient(c, mail('four'), 8, { test: true })
    await add('partner_applications', { name: 'A', email: mail('partner'), phone: phone(), firm: 'A', partner_type: 'agency', city: 'Chennai', state: 'TN', client_count: 5, created_at: at(8) })
    for (const [source, medium] of [['google', 'cpc'], ['facebook', 'paid_social'], ['google', 'organic']])
      await add('ecom_sessions', { session_id: crypto.randomUUID(), visitor_key: ACTOR, started_at: at(8), utm_source: source, utm_medium: medium })

    const [seven, eight, nine] = [await reach(7), await reach(8), await reach(9)]
    const some = (n: Numbers, way: Way) => [n[way].contacts, n[way].answers, n[way].previews, n[way].opened]
    expect([some(seven, 'calls'), some(eight, 'calls'), some(nine, 'calls')]).toEqual([[1, 0, 0, 0], [1, 1, 1, 0], [0, 0, 0, 0]])
    expect([some(eight, 'whatsapp'), some(nine, 'whatsapp')]).toEqual([[1, 0, 0, 0], [0, 1, 0, 0]])
    expect([some(seven, 'emails'), some(eight, 'emails'), some(nine, 'emails')]).toEqual([[0, 0, 0, 0], [1, 0, 1, 0], [0, 1, 0, 1]])
    expect([some(seven, 'known'), some(eight, 'known'), some(nine, 'known')]).toEqual([[1, 0, 0, 0], [0, 0, 1, 1], [0, 1, 0, 0]])
    expect([some(eight, 'partners'), some(eight, 'ads'), some(eight, 'own')]).toEqual([[0, 1, 0, 0], [2, 0, 0, 0], [0, 0, 0, 0]])
    // Days add up: a week is the sum of its days.
    const sum = totalOf(await reach(7, 9))
    for (const k of ['contacts', 'answers', 'previews', 'opened'] as const) expect(sum[k]).toBe(totalOf(seven)[k] + totalOf(eight)[k] + totalOf(nine)[k])
  })

  it('costs land on their way; one nobody recorded is named, not 0', async () => {
    const called = phone()
    const a = await contact({ phone: called })
    const r = await run()
    await call(a, 8, { answered_at: at(8), cost_paise: 120, ai_cost_paise: 30, workflow_run_id: r })
    await add('workflow_steps', { run_id: r, node_id: 'n', node_type: 'ai', status: 'ok', output: { usage: { cost: 1.5 } }, finished_at: at(8) })
    await call(await contact(), 9, { status: 'no_answer' })
    await message(a, 8, 'out')
    await message(a, 8, 'in')
    const m = await run()
    await thread(mail('one'), [8], { run_id: m })
    await add('workflow_steps', { run_id: m, node_id: 'n', node_type: 'ai', status: 'ok', output: { usage: { cost: 2.5 } }, finished_at: at(8) })
    const c = await campaign()
    await recipient(c, mail('two'), 8)
    await recipient(c, called, 8, { channel: 'whatsapp' })
    const partner = await add('partners', { email: mail('friend'), partner_type: 'agency', commission_pct: 10, commission_months: 12 })
    for (const status of ['accrued', 'void']) await add('partner_commissions', { partner_id: partner, charge_paise: 100_000, commission_paise: 5000, status, created_at: at(8) })
    const free = await owner('designed', 9, { phone: called })
    await add('site_studio_sessions', { owner_id: free, product: 'store', spent_inr: 500, generated_at: at(8) })
    await add('site_studio_sessions', { owner_id: await owner('paid-design', 7), product: 'store', spent_inr: 400, generated_at: at(8), design_payments: JSON.stringify([{ payment: 'pay_1', inr: 1000 }]) })
    h.google.mockResolvedValue({ kpis: { cost: 120.5 }, account: { currency_code: 'INR' } })
    h.meta.mockRejectedValue(new Error('no answer'))

    const day = (n: number) => lib.countDays({ from: D(n), to: D(n) }, [])
    const eight = await day(8)
    expect(Object.fromEntries(Object.entries(eight).map(([w, x]) => [w, x.cost]))).toEqual({
      calls: { paise: 150 + 150 + 50_000, gaps: [] }, whatsapp: { paise: 100, gaps: [] }, emails: { paise: 250, gaps: ['mailbox'] }, known: { paise: 105, gaps: [] },
      partners: { paise: 5000, gaps: [] }, ads: { paise: 12_050, gaps: ['meta_ads'] }, own: { paise: 0, gaps: [] },
    })
    expect(eight.own.signups).toBe(0)
    expect((await day(9)).calls).toMatchObject({ signups: 1, cost: { paise: 0, gaps: [] } })

    await call(await contact(), 10, { answered_at: at(10) })
    h.google.mockResolvedValue({ kpis: { cost: 9 }, account: { currency_code: 'USD' } })
    h.meta.mockRejectedValue(new IntegrationNotConnectedError('meta', 'x'))
    const ten = await day(10)
    expect([ten.calls.cost, ten.ads.cost]).toEqual([{ paise: 0, gaps: ['call_price'] }, { paise: 0, gaps: ['ads_currency'] }])
  })

  describe('the day kept at 20:00', () => {
    const keep = (now: Date, from = 8) => lib.keepDays([], { goal: { ...goal, from: D(from) } }, now)
    const kept = async () => (await q(`SELECT to_char(day, 'YYYY-MM-DD') AS day, (numbers #>> '{calls,contacts}')::int AS calls, closed_at IS NOT NULL AS closed FROM new_store_days WHERE day >= '2033-01-01' ORDER BY new_store_days.day`))
      .map((r: { day: string; calls: number; closed: boolean }) => [Number(r.day.slice(-2)), r.calls, r.closed])

    it('is written in the evening, filled up after midnight, and final two days later', async () => {
      await call(await contact(), 8)
      expect(await keep(at(8, '19:59'))).toEqual([])
      expect(await keep(at(8, '20:00'))).toEqual([D(8)])
      expect(await keep(at(8, '21:00'))).toEqual([])
      await call(await contact(), 8, { started_at: at(8, '21:30') })
      expect(await keep(at(9, '00:00'))).toEqual([D(8)])
      expect(await kept()).toEqual([[8, 2, false]])
      expect(await keep(at(9, '10:00'))).toEqual([])
      expect(await keep(at(9, '20:00'))).toEqual([D(9)])
      expect(await keep(at(10, '00:00'))).toEqual([D(8), D(9)])
      expect(await kept()).toEqual([[8, 2, true], [9, 0, false]])

      // Final is final, but a sign-up is always counted from the records.
      await call(await contact(), 8, { started_at: at(8, '13:00') })
      await call(await contact(), 10)
      await owner('late', 8)
      expect(await keep(at(10, '01:00'))).toEqual([])
      const sum = await lib.numbersFor({ from: D(8), to: D(10) }, [])
      expect([sum.calls.contacts, sum.own.signups]).toEqual([3, 1])
      expect((await lib.numbersFor({ from: D(8), to: D(8) }, [])).calls.contacts).toBe(2)

      const list = await lib.keptDays(1)
      expect([list.rows.map(r => [r.day, r.closed]), list.total]).toEqual([[[D(9), false], [D(8), true]], 2])
    })

    it('fills in days nobody kept, and waits a week for the ad platforms', async () => {
      h.google.mockRejectedValue(new Error('down'))
      expect(await keep(at(12, '09:00'), 4)).toEqual([4, 5, 6, 7, 8, 9, 10, 11].map(D))
      expect((await kept()).filter((r: unknown[]) => r[2]).map((r: unknown[]) => r[0])).toEqual([4, 5])
      h.google.mockResolvedValue({ kpis: { cost: 5 }, account: { currency_code: 'INR' } })
      expect(await keep(at(12, '10:00'), 4)).toEqual([6, 7, 8, 9, 10].map(D))
      const ads = await q(`SELECT to_char(day, 'DD') AS d, numbers #> '{ads,cost}' AS cost FROM new_store_days WHERE closed_at IS NOT NULL ORDER BY new_store_days.day`)
      expect(ads.map((r: any) => [Number(r.d), r.cost.paise, r.cost.gaps.length])).toEqual([[4, 0, 1], [5, 0, 1], [6, 500, 0], [7, 500, 0], [8, 500, 0], [9, 500, 0], [10, 500, 0]])
    })
  })

  const member = (n: string, status = 'active') => add('controller_users', { email: mail(n), name: n, role: 'support', status })

  it('nothing is set before somebody types it in, and a goal that makes no sense is refused', async () => {
    const id = await member('asha')
    expect(await lib.readSettings()).toEqual({ goal: null, mail: { on: false, to: [] } })
    expect(await lib.saveSettings({ goal: { ...goal, marks: [{ day: D(20), stores: 2 }, { day: D(10), stores: 1 }] } }, id)).toEqual({ goal: { ...goal, marks: [{ day: D(10), stores: 1 }, { day: D(20), stores: 2 }] }, mail: { on: false, to: [] } })
    const refused = (o: Partial<Goal>) => lib.saveSettings({ goal: { ...goal, ...o } }, id).then(() => 'saved', e => e.code)
    expect(await refused({ until: goal.from })).toBe('days')
    expect(await refused({ least: 3 })).toBe('order')
    for (const marks of [[{ day: '2033-04-01', stores: 1 }], [{ day: D(5), stores: 1 }, { day: D(5), stores: 2 }], [{ day: D(5), stores: 2 }, { day: D(6), stores: 1 }], [{ day: D(5), stores: 3 }]]) expect(await refused({ marks })).toBe('marks')

    await expect(lib.saveSettings({ mail: { on: true, to: [crypto.randomUUID()] } }, id)).rejects.toMatchObject({ code: 'nobody' })
    expect((await lib.saveSettings({ mail: { on: true, to: [id, id, crypto.randomUUID()] } }, id)).mail).toEqual({ on: true, to: [id] })
    expect((await lib.readSettings()).goal?.marks).toHaveLength(2)
    expect((await lib.team()).filter(m => m.id === id)).toEqual([{ id, name: 'asha' }])
    expect([{ goal: { ...goal, least: 0 } }, { goal: { ...goal, from: '1 March' } }, { mail: { on: true, to: ['x'] } }, { other: 1 }].map(p => lib.settingsPatch.safeParse(p).success)).toEqual([false, false, false, false])
  })

  it('the evening mail: off by default, once a day, only to active members, and no names in it', async () => {
    const [asha, gone] = [await member('asha'), await member('gone', 'suspended')]
    await lib.saveSettings({ goal }, asha)
    await call(await contact({ business_name: 'Secret Shop' }), 8, { answered_at: at(8) })
    await lib.keepDays([], { goal: { ...goal, from: D(8) } }, at(8, '20:00'))
    const on = { mail: { on: true, to: [asha, gone] } }
    expect(await lib.sendEvening(await lib.readSettings(), at(8, '20:05'))).toEqual({ sent: 0, failed: 0 })
    expect(await lib.sendEvening(on, at(8, '19:00'))).toEqual({ sent: 0, failed: 0 })
    expect(h.send).not.toHaveBeenCalled()

    h.send.mockRejectedValueOnce(new Error('refused'))
    expect(await lib.sendEvening(on, at(8, '20:05'))).toEqual({ sent: 0, failed: 1 })
    expect(await lib.sendEvening(on, at(8, '21:05'))).toEqual({ sent: 1, failed: 0 })
    expect(await lib.sendEvening(on, at(8, '22:05'))).toEqual({ sent: 0, failed: 0 })
    const sent = h.send.mock.calls.at(-1)![0]
    expect(sent).toMatchObject({ to: mail('asha'), kind: 'new_stores', subject: '8 March: 0 of 2 stores' })
    expect(sent.text).toContain('Next: 1 store by 10 March.')
    expect(sent.text).toContain('Calls in India: 1 contact, 1 answer, cost unknown')
    expect(sent.html).toContain('Calls in India')
    expect(sent.text + sent.html).not.toContain('Secret Shop')
  })

  it('looks into live stores until each has a product of its own, and remembers only when', async () => {
    const c = await cp.connect()
    try {
      await c.query('CREATE TEMP TABLE products (name text, sku text, is_active boolean, created_at timestamptz)')
      const row = (name: string, sku: string | null, day: number, active = true) => c.query('INSERT INTO products VALUES ($1, $2, $3, $4)', [name, sku, active, at(day)])
      const first = async () => (await c.query(lib.OWN_PRODUCT)).rows[0].at
      await row('Cotton Shirt', 'COTTON-001', 1)
      await row('பருத்தி சட்டை', 'ITEM-0002', 1)
      await row('Mine, but hidden', 'X-1', 2, false)
      expect(await first()).toBeNull()
      await row('Blue saree', 'SAR-7', 6)
      expect(await first()).toEqual(at(6))
      await row('My own shirt', 'COTTON-001', 3)
      expect(await first()).toEqual(at(3))
    } finally {
      await c.query('DROP TABLE IF EXISTS pg_temp.products').catch(() => {})
      c.release()
    }

    const ids = [await store('new'), await store('seen', { seen: at(4) }), await store('empty'), await store('down')]
    for (const [i, id] of ids.entries()) await add('tenant_infra', { tenant_id: id, rds_endpoint: 'db.example', rds_db: `s${i}-${tag}` })
    h.tenant.mockImplementation(async (conn: { dbName: string }) => {
      if (conn.dbName === `s3-${tag}`) throw new Error('no answer')
      return conn.dbName === `s0-${tag}` || conn.dbName === `s1-${tag}` ? at(3) : null
    })
    expect(await lib.lookForOwnProducts()).toMatchObject({ found: 2, failed: 1 })
    const now = async (id: string) => (await q('SELECT own_products_at AS own, products_seen_at IS NOT NULL AS seen FROM tenants WHERE id = $1', [id]))[0]
    // A product older than the last look became its own only then.
    expect([await now(ids[0]), await now(ids[1]), await now(ids[2]), await now(ids[3])]).toEqual([{ own: at(3), seen: true }, { own: at(4), seen: true }, { own: null, seen: true }, { own: null, seen: false }])
  })

  it('the page: a period, the goal and where it stands, team names only for who may choose them', async () => {
    await member('asha')
    await lib.saveSettings({ goal }, await member('ravi'))
    await store('full', { own: 5, paid: 8 })
    const v = await lib.newStoresView('week', false, at(10))
    expect(v).toMatchObject({ span: 'week', range: { from: D(7), to: D(10) }, goal, mail: { on: false, to: [] }, team: [] })
    expect([v.state?.stores, v.state?.behind, v.numbers.own.paid, v.numbers.own.live]).toEqual([1, 0, 1, 0])
    expect((await lib.newStoresView('today', true, at(10))).team.map(m => m.name)).toEqual(expect.arrayContaining(['asha', 'ravi']))
  })
})
