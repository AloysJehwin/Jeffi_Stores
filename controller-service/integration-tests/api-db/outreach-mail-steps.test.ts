// @vitest-environment node
//
// DB-backed (jeffi_test): the ready-made workflow "Store preview by email" in the real engine, from the start form to each
// of its ends. Made up: the mail server, the name servers and the pictures of the examples.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import crypto from 'crypto'
import { API_DB_ENABLED, requireTestDb } from '../../../packages/store-core/integration-tests/db/harness'
import { endPool } from '../../../packages/store-core/integration-tests/db/helpers'
import { getWorkflowTemplate } from '@controller/lib/outreach/workflows/templates'

const h = vi.hoisted(() => ({ send: vi.fn(), check: vi.fn(), abroad: true }))
vi.mock('@controller/lib/region/intl-signups', () => ({ intlSignupsEnabled: async () => h.abroad }))
vi.mock('@/lib/shared/mail-audit', () => ({ sendAuditedMail: h.send }))
vi.mock('@controller/lib/outreach/mail/check', async orig => ({ ...(await orig<typeof import('@controller/lib/outreach/mail/check')>()), checkAddress: h.check }))
vi.mock('@controller/lib/store-preview/pictures', () => ({ withKnownPictures: async (catalog: unknown) => ({ catalog, complete: true }), fillPictures: async () => {} }))

describe.skipIf(!API_DB_ENABLED)('Store preview by email (real DB, real engine)', () => {
  let cp: any
  let mail: typeof import('@controller/lib/outreach/mail/threads') & typeof import('@controller/lib/outreach/mail/settings') & typeof import('@controller/lib/outreach/mail/send') &
    typeof import('@controller/lib/outreach/mail/no-contact') & typeof import('@controller/lib/outreach/mail/erase')
  let executions: typeof import('@controller/lib/outreach/workflows/executions')
  let engine: typeof import('@controller/lib/outreach/workflows/engine')
  let LookupFailed: new (...a: any[]) => Error
  let workflowId = ''
  const tag = crypto.randomBytes(3).toString('hex')
  const ACTOR = { id: null as string | null, label: `apitest-${tag}` }
  const ADMIN = { id: crypto.randomUUID(), label: ACTOR.label }
  const at = (n: number | string) => `shop${n}@s-${tag}.example`
  // Tuesday 5 January 2027, 10:00 in New York.
  const T0 = new Date('2027-01-05T15:00:00Z')
  const q = async (sql: string, params: unknown[] = []) => (await cp.query(sql, params)).rows
  const row = (n: number | string, o: Record<string, unknown> = {}) => ({
    business_name: `Sharma Sweets ${n}`, email: at(n), country: 'US', region: 'US-NY', city: 'New York', category: 'food and sweets shop', found_on: 'openstreetmap.org', ...o,
  })
  const settings = (o: Record<string, unknown> = {}) =>
    mail.saveMailSettings({ mode: 'live', fromName: 'Asha', fromAddress: `asha@m-${tag}.example`, postalAddress: '12 Test Road, Chennai', testAddresses: [at('me')], dailyLimit: 50, gapMinutes: 1, ...o } as any, ADMIN)
  const runOf = async (id: string) => (await q(`SELECT * FROM workflow_runs WHERE id = $1`, [id]))[0]
  const threadOf = async (runId: string) => (await q(`SELECT * FROM outreach_mail_threads WHERE run_id = $1`, [runId]))[0]
  const dueNow = async (runId: string) => {
    await q(`UPDATE workflow_runs SET wake_at = now() - interval '1 minute', lease_until = NULL WHERE id = $1`, [runId])
    await engine.runDueWorkflows(new Date())
  }
  const started = async (mode: 'test' | 'production', r: Record<string, unknown>) => {
    const exec = await executions.createExecution({ workflowId, mode, source: { kind: 'rows', rows: [r] } }, ACTOR)
    if (mode === 'production') {
      await q(`UPDATE workflow_executions SET scheduled_at = '2000-01-01' WHERE id = $1`, [exec.id])
      await executions.startDueExecutions(new Date())
    }
    const runs = await q(`SELECT id FROM workflow_runs WHERE execution_id = $1`, [exec.id])
    expect(runs, 'one row makes one run').toHaveLength(1)
    if (mode === 'production') await dueNow(runs[0].id)
    return runs[0].id as string
  }

  beforeAll(async () => {
    requireTestDb()
    cp = (await import('@/lib/tenant-registry')).controlPlanePool()
    mail = Object.assign({}, ...(await Promise.all([
      import('@controller/lib/outreach/mail/threads'), import('@controller/lib/outreach/mail/settings'), import('@controller/lib/outreach/mail/send'), import('@controller/lib/outreach/mail/no-contact'),
      import('@controller/lib/outreach/mail/erase'),
    ])))
    LookupFailed = (await import('@controller/lib/outreach/mail/check')).LookupFailed as any
    executions = await import('@controller/lib/outreach/workflows/executions')
    engine = await import('@controller/lib/outreach/workflows/engine')
    const store = await import('@controller/lib/outreach/workflows/store')
    const wf = await store.createWorkflow({ name: `apitest mails ${tag}` }, ACTOR)
    workflowId = wf.id
    await store.updateDraft(wf.id, { graph: getWorkflowTemplate('store-preview-email')!.build({ showcaseAgentId: '' }) }, ACTOR)
    await store.publishWorkflow(wf.id, ACTOR)
  }, 60_000)
  const clear = async () => {
    await q(`DELETE FROM outreach_mail_threads WHERE address LIKE $1`, [`%@s-${tag}.example`])
    await q(`DELETE FROM outreach_mail_settings WHERE updated_by = $1`, [ADMIN.id])
    await q(`DELETE FROM store_previews WHERE created_by = $1`, [`workflow:${workflowId}`])
    await q(`DELETE FROM outreach_shops WHERE found_by = $1`, [ACTOR.label])
    await q(`DELETE FROM ecom_marketing_suppressions WHERE value LIKE $1`, [`%${tag}.example`])
    await q(`DELETE FROM workflow_events WHERE data->>'name' = 'mail.outreach' AND created_at > now() - interval '1 hour'`)
    await q(`DELETE FROM workflow_steps WHERE run_id IN (SELECT id FROM workflow_runs WHERE workflow_id = $1)`, [workflowId])
    await q(`DELETE FROM workflow_runs WHERE workflow_id = $1`, [workflowId])
    await q(`DELETE FROM workflow_executions WHERE workflow_id = $1`, [workflowId])
    await q(`DELETE FROM outreach_events WHERE actor = $1`, [ACTOR.label])
  }
  beforeEach(async () => {
    await clear()
    vi.stubEnv('OUTREACH_SMTP_URL', 'smtps://user:pass@mail.example')
    let n = 0
    h.send.mockReset().mockImplementation(async () => ({ messageId: `<w${++n}-${tag}@mail.example>` }))
    h.check.mockReset().mockImplementation(async (address: string) => ({ address, fault: null, meant: null, role: false, free: false, mailHost: 'mx.example', checkedAt: new Date().toISOString() }))
    h.abroad = true
    await settings()
  })
  afterAll(async () => {
    vi.unstubAllEnvs()
    if (!cp) return
    await clear()
    await q(`UPDATE workflows SET current_version_id = NULL WHERE id = $1`, [workflowId])
    await q(`DELETE FROM workflow_versions WHERE workflow_id = $1`, [workflowId])
    await q(`DELETE FROM workflows WHERE id = $1`, [workflowId])
    await endPool()
  })

  it('makes the preview, writes three drafts and waits; the answer goes on with their words', async () => {
    const id = await started('production', row(1))
    const waiting = await runOf(id)
    expect(waiting).toMatchObject({ status: 'waiting', subject_type: 'none', subject_id: null, current_node_id: 'mail' })
    const t = await threadOf(id)
    expect(t).toMatchObject({ state: 'draft', address: at(1), name: 'Sharma Sweets 1', country: 'US', zone: 'America/New_York', found_on: 'openstreetmap.org', is_test: false, wait_days: 10 })
    expect(t.preview_url).toMatch(/\/store-preview\/[\w-]{22}$/)
    const mails = await q(`SELECT step, subject, body, after_days FROM outreach_mails WHERE thread_id = $1 ORDER BY step`, [t.id])
    expect(mails.map((m: any) => m.after_days)).toEqual([0, 4, 7])
    for (const m of mails) {
      expect(m.subject).toBe('What Sharma Sweets 1 could look like as an online store')
      expect(m.body).toContain(t.preview_url)
    }
    expect(h.send).not.toHaveBeenCalled()

    await mail.releaseThreads([t.id], ACTOR.label, T0)
    expect(await mail.sendDue(T0)).toMatchObject({ sent: 1 })
    expect(h.send.mock.calls[0][0]).toMatchObject({ to: at(1), subject: 'What Sharma Sweets 1 could look like as an online store' })
    expect((await runOf(id)).status).toBe('waiting')

    await mail.noteAnswer(t.id, 'Looks nice, what does it cost?', null)
    await mail.endThreads({ ids: [t.id] }, 'replied', null)
    const done = await runOf(id)
    expect(done).toMatchObject({ status: 'completed', outcome: 'answered' })
    expect(done.context.nodes.mail).toMatchObject({ state: 'replied', reason: '', answer: 'Looks nice, what does it cost?', address: at(1), test: false })
  }, 60_000)

  it.each([
    ['replied', 'signed_up', 'signed_up'], ['stopped', 'said_no', 'stopped'], ['stopped', 'link', 'stopped'], ['no_answer', null, 'no_answer'], ['failed', 'bounced', 'not_written'],
  ] as const)('ended as %s (%s): the run ends as %s', async (state, reason, outcome) => {
    const id = await started('production', row(2))
    await mail.endThreads({ ids: [(await threadOf(id)).id] }, state, reason)
    expect(await runOf(id)).toMatchObject({ status: 'completed', outcome })
  }, 60_000)

  it('waits on when nothing has ended yet, and finds the end by itself when nobody told it', async () => {
    const id = await started('production', row(3))
    await dueNow(id)
    const again = await runOf(id)
    expect(again).toMatchObject({ status: 'waiting', current_node_id: 'mail' })
    expect(new Date(again.wake_at).getTime()).toBeGreaterThan(Date.now() + 2 * 86_400_000)
    await q(`UPDATE outreach_mail_threads SET state = 'stopped', reason = 'link', ended_at = now() WHERE run_id = $1`, [id])
    await dueNow(id)
    expect(await runOf(id)).toMatchObject({ status: 'completed', outcome: 'stopped' })
  }, 60_000)

  it('goes on when their data was deleted', async () => {
    const id = await started('production', row(4))
    await mail.eraseThread((await threadOf(id)).id, ACTOR.label)
    if ((await runOf(id))?.status === 'waiting') await dueNow(id)
    const run = await runOf(id)
    expect(run ? run.status : 'gone').not.toBe('waiting')
  }, 60_000)

  it('a test writes to test addresses only, and there without any rule of a country', async () => {
    const real = await started('test', row(5))
    expect(await runOf(real)).toMatchObject({ status: 'completed', outcome: 'not_written' })
    expect((await runOf(real)).context.nodes.mail).toMatchObject({ state: 'failed', error: 'not_a_test_address' })
    expect(await threadOf(real)).toBeUndefined()

    await settings({ mode: 'test' })
    const mine = await started('test', row('me', { country: 'IN', region: '' }))
    const t = await threadOf(mine)
    expect(t).toMatchObject({ state: 'draft', is_test: true, country: 'IN' })
    await mail.releaseThreads([t.id], ACTOR.label, T0)
    expect(await mail.sendDue(T0)).toMatchObject({ sent: 1 })
    expect(h.send.mock.calls.map(c => c[0].to)).toEqual([at('me')])
  }, 60_000)

  it.each([
    ['a country whose rule is closed', { country: 'Germany' }, 'country_closed'],
    ['Australia before a person has looked at their page', { country: 'Australia', region: 'AU-NSW' }, 'not_seen'],
    ['a shop that is not on the list', { shop: crypto.randomUUID() }, 'not_on_the_list'],
    ['an address with a typing mistake', { email: 'info@gmial.com' }, 'address_typo'],
  ])('writes nothing for %s', async (_what, o, error) => {
    const id = await started('production', row(6, o))
    const run = await runOf(id)
    expect(run).toMatchObject({ status: 'completed', outcome: 'not_written' })
    expect(run.context.nodes.mail).toMatchObject({ state: 'failed', error })
    expect(await threadOf(id)).toBeUndefined()
  }, 60_000)

  it('writes nothing without a preview: no store can be opened there yet', async () => {
    h.abroad = false
    const id = await started('production', row(6))
    expect(await runOf(id)).toMatchObject({ status: 'completed', outcome: 'no_preview' })
    expect((await runOf(id)).context.nodes.preview).toMatchObject({ error: 'country' })
    expect(await threadOf(id)).toBeUndefined()
  }, 60_000)

  it('writes to a shop in Australia once a person has noted what its page says', async () => {
    const [shop] = await q(
      `INSERT INTO outreach_shops (source_ref, name, trade, country, region, language, email, way, found_by, seen_note, seen_at) VALUES ($1, 'Sydney Sarees', 'clothes', 'AU', 'AU-NSW', 'en', $2, 'mail_check', $3, $4, now()) RETURNING id`,
      [`node/${tag}7`, at(7), ACTOR.label, 'Contact page: "Email us about the shop"']
    )
    const id = await started('production', row(7, { country: 'AU', region: 'AU-NSW', shop: shop.id }))
    expect(await threadOf(id)).toMatchObject({ state: 'draft', shop_id: shop.id, zone: 'Australia/Sydney', seen_on: 'Contact page: "Email us about the shop"' })
    expect((await q(`SELECT source, source_ref FROM store_previews WHERE created_by = $1`, [`workflow:${workflowId}`]))[0]).toEqual({ source: 'shop_list', source_ref: shop.id })
  }, 60_000)

  it('never writes to who said no, nor twice to the same business', async () => {
    const first = await started('production', row(8))
    await mail.releaseThreads([(await threadOf(first)).id], ACTOR.label, T0)
    await mail.sendDue(T0)
    const second = await started('production', row(8))
    expect((await runOf(second)).context.nodes.mail).toMatchObject({ error: 'written_before' })

    await mail.saysNo({ emails: [at(9)] }, { as: 'unsubscribed', why: 'link', source: 'test', actor: ACTOR.label })
    const no = await started('production', row(9))
    expect(await runOf(no)).toMatchObject({ status: 'completed', outcome: 'stopped' })
    expect((await runOf(no)).context.nodes.mail).toMatchObject({ state: 'stopped', reason: 'no_contact' })
  }, 60_000)

  it('asks again later when the name servers do not answer', async () => {
    h.check.mockRejectedValueOnce(new LookupFailed('s.example', 'ETIMEOUT'))
    const id = await started('production', row(10))
    const held = await runOf(id)
    expect(held.current_node_id).toBe('mail')
    expect(held.status).toBe('waiting')
    expect(await threadOf(id)).toBeUndefined()
    await dueNow(id)
    expect(await threadOf(id)).toMatchObject({ state: 'draft' })
    expect(await q(`SELECT count(*)::int AS n FROM store_previews WHERE created_by = $1`, [`workflow:${workflowId}`])).toEqual([{ n: 1 }])
  }, 60_000)
})
