// @vitest-environment node
//
// DB-backed (jeffi_test): whom the scenarios for customers find. What only a shop's own database knows is mocked (shops.ts).
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import crypto from 'crypto'
import { API_DB_ENABLED, requireTestDb } from '../../../packages/store-core/integration-tests/db/harness'
import { endPool } from '../../../packages/store-core/integration-tests/db/helpers'
import type { ScenarioKey } from '@controller/lib/ecom-campaigns/scenarios/catalog'
import type { ShopState } from '@controller/lib/ecom-campaigns/scenarios/shops'

const m = vi.hoisted(() => ({ states: new Map<string, unknown>() }))
vi.mock('@controller/lib/ecom-campaigns/scenarios/shops', () => ({ readShops: async (ids: string[]) => new Map(ids.filter(id => m.states.has(id)).map(id => [id, m.states.get(id)])) }))

describe.skipIf(!API_DB_ENABLED)('scenarios for customers (real DB)', () => {
  let cp: any
  let read: typeof import('@controller/lib/ecom-campaigns/scenarios/audience')['readScenario']
  const tag = crypto.randomBytes(3).toString('hex')
  const mail = (who: string) => `apitest-${who}-${tag}@jeffi.test`
  const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString()
  const owners: string[] = []
  const tenants: string[] = []
  let workflow = ''

  const owner = async (who: string) => {
    const r = await cp.query(`INSERT INTO owners (email, name) VALUES ($1, $2) RETURNING id`, [mail(who), who])
    owners.push(r.rows[0].id)
    return r.rows[0].id as string
  }
  const shop = async (who: string, liveDays: number, o: { state?: Partial<ShopState>; status?: string; job?: string } = {}) => {
    const id = crypto.randomUUID()
    tenants.push(id)
    await cp.query(`INSERT INTO tenants (id, slug, display_name, status, service_types) VALUES ($1, $2, $3, $4, '{store}'::text[])`, [id, `apitest-${id.slice(0, 8)}`, `Shop of ${who}`, o.status ?? 'active'])
    await cp.query(`INSERT INTO owner_tenants (owner_id, tenant_id) VALUES ($1, $2)`, [await owner(who), id])
    await cp.query(`INSERT INTO provisioning_jobs (tenant_id, step, status, created_at, updated_at) VALUES ($1, 'done', $2, $3, $3)`, [id, o.job ?? 'done', ago(liveDays)])
    if (o.state) m.states.set(id, { needsProducts: false, needsPayments: false, ordered: false, ...o.state })
    return id
  }
  const site = async (who: string, o: { idle: number; page?: boolean; live?: boolean }) => {
    const id = await owner(who)
    const add = (status: string, page: boolean, published: string | null, days: number) =>
      cp.query(`INSERT INTO showcase_sites (owner_id, slug, status, business, page, published_at, updated_at) VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6, $7)`, [
        id, `apitest-${crypto.randomBytes(5).toString('hex')}`, status, JSON.stringify({ name: `Site of ${who}` }), page ? '{"blocks":[]}' : null, published, ago(days),
      ])
    await add('draft', o.page !== false, null, o.idle)
    if (o.live) await add('live', true, ago(20), 20)
  }
  const found = async (key: ScenarioKey, after: number) => {
    const t = await read(key, after)
    expect(t.headers).not.toContain('shop')
    return t.rows.map(r => r.values.Email).filter(e => e.endsWith(`-${tag}@jeffi.test`)).map(e => e.split('-')[1]).sort()
  }

  beforeAll(async () => {
    requireTestDb()
    cp = (await import('@/lib/tenant-registry')).controlPlanePool()
    read = (await import('@controller/lib/ecom-campaigns/scenarios/audience')).readScenario
    await shop('empty', 5, { state: { needsProducts: true, needsPayments: true } })
    await shop('stocked', 5, { state: {} })
    await shop('unread', 5)
    await shop('fresh', 1, { state: { needsProducts: true } })
    await shop('building', 5, { state: { needsProducts: true }, job: 'running' })
    await shop('paused', 40, { state: {}, status: 'suspended' })
    const called = await shop('called', 5, { state: { needsPayments: true } })
    await shop('quiet', 40, { state: {} })
    await shop('selling', 40, { state: { ordered: true } })
    await shop('old', 300, { state: {} })

    const w = await cp.query(`INSERT INTO workflows (slug, name) VALUES ($1, 'Test') RETURNING id`, [`apitest-${tag}`])
    workflow = w.rows[0].id
    const v = await cp.query(`INSERT INTO workflow_versions (workflow_id, version, graph) VALUES ($1, 1, '{}'::jsonb) RETURNING id`, [workflow])
    await cp.query(`INSERT INTO workflow_runs (workflow_id, version_id, subject_type, source_ref) VALUES ($1, $2, 'none', $3)`, [workflow, v.rows[0].id, `owner:setup.stalled:${called}:2026-12-28`])

    await site('drawn', { idle: 6 })
    await site('blank', { idle: 6, page: false })
    await site('busy', { idle: 1 })
    await site('second', { idle: 6, live: true })
  })

  afterAll(async () => {
    if (!cp) return
    await cp.query(`DELETE FROM workflow_runs WHERE workflow_id = $1`, [workflow])
    await cp.query(`DELETE FROM workflow_versions WHERE workflow_id = $1`, [workflow])
    await cp.query(`DELETE FROM workflows WHERE id = $1`, [workflow])
    await cp.query(`DELETE FROM showcase_sites WHERE owner_id = ANY($1::uuid[])`, [owners])
    await cp.query(`DELETE FROM provisioning_jobs WHERE tenant_id = ANY($1::uuid[])`, [tenants])
    await cp.query(`DELETE FROM owner_tenants WHERE tenant_id = ANY($1::uuid[])`, [tenants])
    await cp.query(`DELETE FROM tenants WHERE id = ANY($1::uuid[])`, [tenants])
    await cp.query(`DELETE FROM owners WHERE id = ANY($1::uuid[])`, [owners])
    await endPool()
  })

  it('finds shops without products, once they have been online long enough and only when they can be read', async () => {
    expect(await found('shop_empty', 3)).toEqual(['empty'])
    expect(await found('shop_empty', 1)).toEqual(['empty', 'fresh'])
  })

  it('leaves the payment step to Outreach where it has just asked about it', async () => {
    expect(await found('payments_open', 2)).toEqual(['empty'])
  })

  it('asks about the first order only when the shop is ready to sell', async () => {
    expect(await found('no_order_yet', 14)).toEqual(['quiet'])
    expect(await found('no_order_yet', 3)).toEqual(['quiet', 'stocked'])
  })

  it('asks after the first month, whatever the shop holds', async () => {
    expect(await found('first_month', 30)).toEqual(['quiet', 'selling'])
  })

  it('finds a website that was made but never went online', async () => {
    const t = await read('site_unpublished', 3)
    expect(await found('site_unpublished', 3)).toEqual(['drawn'])
    expect(t.rows.find(r => r.values.Email === mail('drawn'))?.values.Store).toBe('Site of drawn')
  })
})
