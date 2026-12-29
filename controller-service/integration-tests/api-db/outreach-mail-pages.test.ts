// @vitest-environment node
//
// DB-backed (jeffi_test): what the page of the mails to shops reads, and starting a workflow for shops of the list.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import crypto from 'crypto'
import { API_DB_ENABLED, requireTestDb } from '../../../packages/store-core/integration-tests/db/harness'
import { endPool } from '../../../packages/store-core/integration-tests/db/helpers'
import { getWorkflowTemplate } from '@controller/lib/outreach/workflows/templates'

describe.skipIf(!API_DB_ENABLED)('the page of the mails to shops (real DB)', () => {
  let cp: any
  let lib: typeof import('@controller/lib/outreach/mail/list') & typeof import('@controller/lib/outreach/mail/write') & typeof import('@controller/lib/outreach/mail/threads')
  let shops: typeof import('@controller/lib/outreach/shops/store')
  const tag = crypto.randomBytes(3).toString('hex')
  const ACTOR = `apitest-${tag}`
  const ADMIN = { id: crypto.randomUUID(), label: ACTOR }
  const graph = getWorkflowTemplate('store-preview-email')!.file.workflow.graph as any
  const q = async (sql: string, params: unknown[] = []) => (await cp.query(sql, params)).rows
  const address = (n: number | string) => `shop${n}@p-${tag}.example`

  /** A workflow with this graph, published unless told otherwise. */
  const flow = async (name: string, g: unknown, o: { published?: boolean; archived?: boolean; scope?: string } = {}) => {
    const [id, version] = [crypto.randomUUID(), crypto.randomUUID()]
    await q(`INSERT INTO workflows (id, slug, name, scope, draft_graph, archived_at, created_by) VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7)`, [
      id, `${ACTOR}-${id}`, `${name} ${tag}`, o.scope ?? 'outreach', JSON.stringify(g), o.archived ? new Date() : null, ACTOR,
    ])
    await q(`INSERT INTO workflow_versions (id, workflow_id, version, graph) VALUES ($1, $2, 1, $3::jsonb)`, [version, id, JSON.stringify(g)])
    if (o.published !== false) await q(`UPDATE workflows SET current_version_id = $2 WHERE id = $1`, [id, version])
    return { id, version }
  }
  const withInputs = (change: (inputs: any[]) => any[]) => ({
    ...graph, nodes: graph.nodes.map((n: any) => (n.type === 'trigger.manual' ? { ...n, config: { ...n.config, inputs: change(n.config.inputs) } } : n)),
  })
  const run = async (w: { id: string; version: string }, o: { shop?: string; status?: string; test?: boolean } = {}) => {
    const id = crypto.randomUUID()
    await q(`INSERT INTO workflow_runs (id, workflow_id, version_id, subject_type, status, source_ref, is_test, context) VALUES ($1, $2, $3, 'none', $4, $5, $6, $7::jsonb)`, [
      id, w.id, w.version, o.status ?? 'waiting', `${ACTOR}:${id}`, !!o.test, JSON.stringify({ trigger: { data: { shop: o.shop } } }),
    ])
    return id
  }
  const shop = async (n: number, o: { way?: string; country?: string; region?: string; status?: string; seen?: string } = {}) =>
    (await q(
      `INSERT INTO outreach_shops (source_ref, name, trade, country, region, city, language, email, way, status, seen_note, seen_by, seen_at, found_by)
       VALUES ($1, $2, 'clothes', $3, $4, 'Edison', 'en', $5, $6, $7, $8::text, CASE WHEN $8::text IS NULL THEN NULL ELSE $9 END, CASE WHEN $8::text IS NULL THEN NULL ELSE now() END, $9) RETURNING id`,
      [`node/${tag}${n}`, `Shop ${n} ${tag}`, o.country ?? 'US', o.region ?? 'US-NY', address(n), o.way ?? 'mail', o.status ?? 'found', o.seen ?? null, ACTOR]
    ))[0].id as string
  const thread = async (n: number | string, o: Partial<Parameters<typeof lib.createThread>[0]> = {}) =>
    (await lib.createThread({
      address: address(n), name: `Shop ${n} ${tag}`, country: 'US', zone: 'America/New_York', shopId: null, foundOn: 'openstreetmap.org', seenOn: null, previewUrl: null, test: false, waitDays: 10,
      check: { address: address(n), fault: null, meant: null, role: true, free: false, mailHost: 'mx.example', checkedAt: '2027-01-05T10:00:00.000Z' },
      run: { id: crypto.randomUUID(), key: 'mail:1', workflowId: crypto.randomUUID() },
      mails: [{ subject: 'A store', body: 'First', afterDays: 0 }, { subject: 'A store', body: 'Second', afterDays: 4 }], ...o,
    }))!
  const names = async (f: Parameters<typeof lib.listMails>[0] = {}) => (await lib.listMails({ q: tag, ...f })).rows.map(r => r.name.replace(` ${tag}`, ''))

  beforeAll(async () => {
    requireTestDb()
    cp = (await import('@/lib/tenant-registry')).controlPlanePool()
    lib = Object.assign({}, ...(await Promise.all([import('@controller/lib/outreach/mail/list'), import('@controller/lib/outreach/mail/write'), import('@controller/lib/outreach/mail/threads')])))
    shops = await import('@controller/lib/outreach/shops/store')
  })
  const clear = async () => {
    await q(`DELETE FROM outreach_mail_threads WHERE address LIKE $1`, [`%@p-${tag}.example`])
    await q(`DELETE FROM outreach_shops WHERE found_by = $1`, [ACTOR])
    await q(`DELETE FROM workflow_runs WHERE source_ref LIKE $1`, [`${ACTOR}:%`])
    await q(`DELETE FROM workflow_executions WHERE created_by = $1`, [ACTOR])
    await q(`DELETE FROM workflows WHERE created_by = $1`, [ACTOR])
    await q(`DELETE FROM outreach_events WHERE actor = $1`, [ACTOR])
  }
  beforeEach(clear)
  afterAll(async () => {
    await clear()
    await endPool()
  })

  it('lists what waits for a person first, then what moved last, and filters', async () => {
    const at = (id: string, state: string, day: number) => q(`UPDATE outreach_mail_threads SET state = $2, updated_at = $3 WHERE id = $1`, [id, state, `2027-01-0${day}T10:00:00Z`])
    await at((await thread(1)).id, 'sent', 5)
    await at((await thread(2)).id, 'draft', 1)
    await at((await thread(3, { country: 'AU' })).id, 'replied', 7)
    await at((await thread(4, { test: true })).id, 'stopped', 3)
    expect(await names()).toEqual(['Shop 2', 'Shop 3', 'Shop 1', 'Shop 4'])
    expect(await names({ state: ['sent', 'replied'] })).toEqual(['Shop 3', 'Shop 1'])
    expect(await names({ country: ['AU'] })).toEqual(['Shop 3'])
    expect(await names({ test: true })).toEqual(['Shop 4'])
    expect(await names({ q: `SHOP1@p-${tag}` })).toEqual(['Shop 1'])
    expect(await names({ q: `Shop % ${tag}` })).toEqual([])
    const second = await lib.listMails({ q: tag, page: 2, pageSize: 3 })
    expect([second.rows.length, second.total, second.page]).toEqual([1, 4, 2])
  })

  it('gives one with every word, what was checked, and no link that would stop it', async () => {
    const w = await flow('Emails', graph)
    const runId = await run(w)
    const t = await thread(1, { seenOn: 'Contact page', previewUrl: 'https://ecom.example/store-preview/x', run: { id: runId, key: 'mail:1', workflowId: w.id } })
    await q(`UPDATE outreach_mails SET sent_at = '2027-01-06T10:00:00Z' WHERE thread_id = $1 AND step = 0`, [t.id])
    const d = (await lib.mailDetail(t.id))!
    expect(d).toMatchObject({
      name: `Shop 1 ${tag}`, address: address(1), country: 'US', state: 'draft', reason: null, test: false, sent: 1, steps: 2, runId, workflowId: w.id, foundOn: 'openstreetmap.org', seenOn: 'Contact page',
      previewUrl: 'https://ecom.example/store-preview/x', answer: null, check: { role: true, free: false, mailHost: 'mx.example', checkedAt: '2027-01-05T10:00:00.000Z' },
    })
    expect(d.mails.map(m => [m.step, m.subject, m.body, m.afterDays, m.sentAt])).toEqual([[0, 'A store', 'First', 0, '2027-01-06T10:00:00.000Z'], [1, 'A store', 'Second', 4, null]])
    expect(d.foot).toContain('openstreetmap.org')
    expect(d.foot).toContain('[…]')
    expect(JSON.stringify(d)).not.toContain(t.token)
    // A run that was deleted has no page to open.
    await q(`DELETE FROM workflow_runs WHERE id = $1`, [runId])
    expect((await lib.mailDetail(t.id))!.runId).toBeNull()
    expect(await lib.mailDetail(crypto.randomUUID())).toBeNull()
  })

  it('offers only published workflows that write emails and are about no phone number', async () => {
    const good = await flow('Good', graph)
    await flow('Unpublished', graph, { published: false })
    await flow('Archived', graph, { archived: true })
    await flow('Store', graph, { scope: 'platform' })
    await flow('No emails', { ...graph, nodes: graph.nodes.filter((n: any) => n.type !== 'email.outreach') })
    await flow('About a phone', withInputs(all => [...all, { name: 'phone', label: 'Phone', type: 'phone', required: true }]))
    await flow('No address', withInputs(all => all.filter((i: any) => i.name !== 'email')))
    expect((await lib.mailWorkflows()).filter(w => w.name.endsWith(tag))).toEqual([{ id: good.id, name: `Good ${tag}` }])
  })

  it('starts it once for each shop that may get an email, and tells how many were left out', async () => {
    const w = await flow('Emails', graph)
    const seen = 'Contact page: orders to this address'
    const [plain, looked, unseen, dropped, called, written, givenUp] = [
      await shop(1), await shop(2, { way: 'mail_check', country: 'AU', region: 'AU-VIC', seen }), await shop(3, { way: 'mail_check', country: 'AU', region: 'AU-VIC' }), await shop(4, { status: 'dropped' }),
      await shop(5, { way: 'call' }), await shop(6), await shop(7),
    ]
    await thread(6, { shopId: written })
    // Its drafts were stopped before one went out: it may be written to again.
    await lib.endThreads({ ids: [(await thread(7, { shopId: givenUp })).id] }, 'stopped', 'staff')
    const contacts = async () => (await q(`SELECT count(*)::int AS n FROM outreach_contacts`))[0].n
    const before = await contacts()
    const all = [plain, looked, unseen, dropped, called, written, givenUp]
    expect(await lib.writeToShops(w.id, all, ADMIN)).toEqual({ started: 3, left: 4 })
    const [e] = await q(`SELECT * FROM workflow_executions WHERE created_by = $1`, [ACTOR])
    expect(e).toMatchObject({ workflow_id: w.id, version_id: w.version, mode: 'production', status: 'scheduled', total: 3, dry: false })
    expect(e.inputs.map((i: any) => i.shop).sort()).toEqual([plain, looked, givenUp].sort())
    expect(e.inputs.find((i: any) => i.shop === looked)).toMatchObject({ business_name: `Shop 2 ${tag}`, email: address(2), country: 'AU', region: 'AU-VIC', city: 'Edison', category: 'clothes shop', found_on: 'openstreetmap.org', seen })
    expect(await contacts()).toBe(before)

    // Pressed twice, or while a run is still at it: nobody gets two.
    await expect(lib.writeToShops(w.id, all, ADMIN)).rejects.toMatchObject({ code: 'nobody', status: 409 })
    await q(`DELETE FROM workflow_executions WHERE created_by = $1`, [ACTOR])
    await run(w, { shop: plain })
    await run(w, { shop: looked, test: true })
    await run(w, { shop: givenUp, status: 'completed' })
    expect(await lib.writeToShops(w.id, all, ADMIN)).toEqual({ started: 2, left: 5 })
    await expect(lib.writeToShops(crypto.randomUUID(), all, ADMIN)).rejects.toMatchObject({ code: 'no_workflow' })
  })

  it('knows of a listed shop whether it was written to', async () => {
    const [a, b, c] = [await shop(1), await shop(2), await shop(3, { status: 'dropped' })]
    await thread(1, { shopId: a })
    await thread(2, { shopId: b, test: true })
    const rows = await shops.shopsByIds([a, b, c, crypto.randomUUID()])
    expect(Object.fromEntries(rows.map(r => [r.id, r.mail]))).toEqual({ [a]: 'draft', [b]: null })
  })
})
