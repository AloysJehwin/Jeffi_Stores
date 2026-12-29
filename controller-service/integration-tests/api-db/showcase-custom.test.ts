// @vitest-environment node
//
// DB-backed (jeffi_test): a custom design's row on the real table, beside the call's redesigns. A new one sets an open
// redesign aside (one left from before) and, while it is open, no second one starts; each change of stage is a
// compare-and-set that only one of two at once gets through; a live lease keeps an owner's click off a running stage;
// the payment is marked given back once; the sweep finds stages no live worker holds and failed designs not yet paid
// back; the table's checks keep kind and stage together.
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import crypto from 'crypto'
import { API_DB_ENABLED, requireTestDb } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'

describe.skipIf(!API_DB_ENABLED)('custom design rows (real DB)', () => {
  let cp: any
  let store: typeof import('@controller/lib/showcase-custom/store')
  let revisions: typeof import('@controller/lib/showcase-builder/revisions')
  let emptyWishes: typeof import('@controller/lib/showcase-custom/wishes').emptyWishes
  const tag = crypto.randomBytes(4).toString('hex')
  const siteId = crypto.randomUUID()
  const worker = crypto.randomUUID()
  let ownerId = ''

  beforeAll(async () => {
    const url = requireTestDb()
    const cpUrl = process.env.CONTROL_PLANE_DATABASE_URL
    if (cpUrl && new URL(cpUrl).pathname.replace(/^\//, '') !== 'jeffi_test') throw new Error('CONTROL_PLANE_DATABASE_URL must be jeffi_test for this test')
    process.env.CONTROL_PLANE_DATABASE_URL = url
    cp = (await import('@/lib/tenant-registry')).controlPlanePool()
    store = await import('@controller/lib/showcase-custom/store')
    revisions = await import('@controller/lib/showcase-builder/revisions')
    emptyWishes = (await import('@controller/lib/showcase-custom/wishes')).emptyWishes
    ownerId = (await cp.query(`INSERT INTO owners (email, name) VALUES ($1, 'Custom Owner') RETURNING id`, [`custom-${tag}@jeffi.test`])).rows[0].id
    await cp.query(`INSERT INTO showcase_sites (id, owner_id, slug, status, page) VALUES ($1, $2, $3, 'draft', '{}'::jsonb)`, [siteId, ownerId, `custom-site-${tag}`])
  }, 60_000)

  afterAll(async () => {
    if (cp) {
      await cp.query(`DELETE FROM showcase_sites WHERE id = $1`, [siteId]).catch(() => {})
      if (ownerId) await cp.query(`DELETE FROM owners WHERE id = $1`, [ownerId]).catch(() => {})
    }
    await endPool()
  })

  const start = () => store.insertCustom({ siteId, ownerId, tenantId: null, wishes: { ...emptyWishes(), text: 'A calm page for a made-up tea room' } })

  it('sets an open redesign aside, and keeps one open design per site', async () => {
    // Calls make no new versions any more; one may still be open from before.
    const redesign = (await cp.query(`INSERT INTO showcase_site_revisions (site_id, source, brief_hash, request) VALUES ($1, 'call', 'abc', '{}'::jsonb) RETURNING id`, [siteId])).rows[0]?.id as string | undefined
    expect(redesign).toBeTruthy()
    const [a, b] = await Promise.all([start(), start()])
    expect([a, b].filter(Boolean)).toHaveLength(1)
    const id = (a ?? b)!
    expect((await revisions.getRevision(redesign!))?.status).toBe('discarded')
    expect(await revisions.openRevision(siteId)).toBeNull()
    expect(await store.latestCustom(siteId)).toMatchObject({ id, stage: 'wishes', working: false, attempts: 0, charged: null })
  })

  it('lets one of two moves at once through, and keeps clicks off a stage a live worker holds', async () => {
    const d = (await store.latestCustom(siteId))!
    const moves = await Promise.all([1, 2].map(() => store.move(d.id, { from: ['wishes'], to: 'openings', by: 'free', worker, attempts: 'next', set: { chargeRef: `showcase-custom:${d.id}:1`, custom: { tries: 1 } } })))
    expect(moves.filter(Boolean)).toHaveLength(1)
    const held = (await store.latestCustom(siteId))!
    expect(held).toMatchObject({ stage: 'openings', working: true, attempts: 1, workerId: worker, chargeRef: `showcase-custom:${d.id}:1`, custom: { tries: 1 } })
    expect(await store.move(d.id, { from: ['openings'], to: 'choose', by: 'free' })).toBeNull()
    expect(await store.move(d.id, { from: ['openings'], to: 'choose', by: crypto.randomUUID() })).toBeNull()
    expect(await store.heartbeat(d.id, worker)).toBe(true)
    expect(await store.move(d.id, { from: ['openings'], to: 'choose', by: worker, worker: null, set: { charged: { amount: 199, currency: 'INR' }, custom: { openings: [] } } })).toMatchObject({ stage: 'choose', working: false, charged: { amount: 199, currency: 'INR' }, custom: { tries: 1, openings: [] } })
    // A lease that ran out lets a resume take the stage over.
    await store.move(d.id, { from: ['choose'], to: 'building', by: 'free', worker, attempts: 'first' })
    await cp.query(`UPDATE showcase_site_revisions SET worker_at = now() - interval '11 minutes' WHERE id = $1`, [d.id])
    expect(await store.move(d.id, { from: ['building'], by: 'free', worker: crypto.randomUUID(), attempts: 'next' })).toMatchObject({ stage: 'building', working: true, attempts: 2 })
  })

  it('records spend, keeps the old design once and marks the payment given back once', async () => {
    const d = (await store.latestCustom(siteId))!
    await store.addCustomSpend(d.id, 12.3456)
    await store.addCustomSpend(d.id, 7.5)
    await cp.query(`UPDATE showcase_site_revisions SET worker_id = NULL, worker_at = NULL WHERE id = $1`, [d.id])
    await store.move(d.id, { from: ['building'], to: 'ready', by: 'free', set: { ready: true } })
    expect(await store.keepPrior(d.id, { page: null, theme: null })).toBe(true)
    expect(await store.keepPrior(d.id, { page: { order: [], blocks: {} } as never, theme: null })).toBe(false)
    const [x, y] = await Promise.all([store.markRefunded(d.id), store.markRefunded(d.id)])
    expect([x, y].filter(Boolean)).toHaveLength(1)
    expect(await store.getCustom(d.id)).toMatchObject({ stage: 'ready', spentInr: 19.8456, prior: { page: null } })
    expect((await store.getCustom(d.id))?.readyAt).toBeTruthy()
    // A redesign function never takes it: it is not theirs to publish.
    expect(await revisions.readyRevision(siteId)).toBeNull()
  })

  it('finds for the sweep a stage no live worker holds and a failed design not yet paid back', async () => {
    const d = (await store.latestCustom(siteId))!
    const ids = async (list: Promise<{ id: string }[]>) => (await list).map(x => x.id)
    await store.move(d.id, { from: ['ready'], to: 'changing', by: 'free', worker, status: null })
    expect(await ids(store.stalledCustoms(1000))).not.toContain(d.id)
    await cp.query(`UPDATE showcase_site_revisions SET worker_at = now() - interval '11 minutes' WHERE id = $1`, [d.id])
    expect(await ids(store.stalledCustoms(1000))).toContain(d.id)
    await store.move(d.id, { from: ['changing'], to: 'failed', by: 'any', worker: null })
    expect(await ids(store.unrefundedCustoms(1000))).not.toContain(d.id)
    await cp.query(`UPDATE showcase_site_revisions SET refunded_at = NULL WHERE id = $1`, [d.id])
    expect(await ids(store.unrefundedCustoms(1000))).toContain(d.id)
    expect(await ids(store.stalledCustoms(1000))).not.toContain(d.id)
  })

  it('refuses a stage on a redesign and a custom design without one, and an amount paid without its currency', async () => {
    await expect(cp.query(`UPDATE showcase_site_revisions SET stage = NULL WHERE site_id = $1 AND kind = 'custom'`, [siteId])).rejects.toThrow(/stage_check/)
    await expect(cp.query(`UPDATE showcase_site_revisions SET stage = 'wishes' WHERE site_id = $1 AND kind = 'redesign'`, [siteId])).rejects.toThrow(/stage_check/)
    await expect(cp.query(`UPDATE showcase_site_revisions SET charged_amount = 5, charged_currency = NULL WHERE site_id = $1 AND kind = 'custom'`, [siteId])).rejects.toThrow(/charged_check/)
  })
})
