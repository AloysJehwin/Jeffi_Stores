// @vitest-environment node
//
// DB-backed (jeffi_test): whom the scenarios for customers find, and that a shop that can't be read for a while keeps its
// place in the campaign. What only a shop's own database knows is mocked (shops.ts); nothing is sent.
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import crypto from 'crypto'
import { API_DB_ENABLED, requireTestDb } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'
import type { ScenarioKey } from '@controller/lib/ecom-campaigns/scenarios/catalog'
import type { ShopState } from '@controller/lib/ecom-campaigns/scenarios/shops'

const m = vi.hoisted(() => ({ states: new Map<string, unknown>(), deliver: vi.fn() }))
vi.mock('@controller/lib/ecom-campaigns/send', async o => ({ ...(await o<any>()), deliver: m.deliver }))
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
  let campaign = ''

  const owner = async (who: string) => {
    const r = await cp.query(`INSERT INTO owners (email, name) VALUES ($1, $2) RETURNING id`, [mail(who), who])
    owners.push(r.rows[0].id)
    return r.rows[0].id as string
  }
  const shop = async (who: string, liveDays: number, o: { state?: Partial<ShopState>; status?: string; job?: string; name?: string; owner?: string } = {}) => {
    const id = crypto.randomUUID()
    tenants.push(id)
    await cp.query(`INSERT INTO tenants (id, slug, display_name, status, service_types) VALUES ($1, $2, $3, $4, '{store}'::text[])`, [id, `apitest-${id.slice(0, 8)}`, o.name ?? `Shop of ${who}`, o.status ?? 'active'])
    await cp.query(`INSERT INTO owner_tenants (owner_id, tenant_id) VALUES ($1, $2)`, [o.owner ?? (await owner(who)), id])
    await cp.query(`INSERT INTO provisioning_jobs (tenant_id, step, status, created_at, updated_at) VALUES ($1, 'done', $2, $3, $3)`, [id, o.job ?? 'done', ago(liveDays)])
    if (o.state) m.states.set(id, { needsProducts: false, needsPayments: false, readyToSell: !o.state.needsProducts && !o.state.needsPayments, ordered: false, ...o.state })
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
    // Payments rejected or under review: nothing for them to do, but nobody can buy there yet.
    await shop('checked', 40, { state: { readyToSell: false } })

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
    await cp.query(`DELETE FROM ecom_campaigns WHERE name = $1`, [`Scenario ${tag}`])
    await cp.query(`DELETE FROM ecom_campaign_datasets WHERE name = $1`, [`Scenario ${tag}`])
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
    expect(await found('first_month', 30)).toEqual(['checked', 'quiet', 'selling'])
  })

  it('finds a website that was made but never went online', async () => {
    const t = await read('site_unpublished', 3)
    expect(await found('site_unpublished', 3)).toEqual(['drawn'])
    expect(t.rows.find(r => r.values.Email === mail('drawn'))?.values.Store).toBe('Site of drawn')
  })

  it('keeps somebody whose shop cannot be read for a while, and sends them the next step once it can', async () => {
    const { createDataset, refreshDataset } = await import('@controller/lib/ecom-campaigns/datasets')
    const { getCampaign } = await import('@controller/lib/ecom-campaigns/campaigns')
    const { dryRun, runCampaign } = await import('@controller/lib/ecom-campaigns/engine')
    const flaky = await shop('flaky', 5, { state: { needsProducts: true } })
    const both = await owner('both')
    const [first, second] = [await shop('both', 6, { state: { needsProducts: true }, name: 'First', owner: both }), await shop('both', 5, { state: { needsProducts: true }, name: 'Second', owner: both })]
    const { dataset } = await createDataset({ name: `Scenario ${tag}`, origin: { source: 'platform', scenario: 'shop_empty', after: 3 }, defaultConsent: 'unknown', actor: null })
    const steps = [0, 24].map((delayHours, i) => ({ id: `s${i}`, delayHours, when: 'all', email: { subject: 's', body: 'b' } }))
    campaign = (
      await cp.query(`INSERT INTO ecom_campaigns (name, status, scenario, steps, rate_per_minute, quiet_start, quiet_end) VALUES ($1, 'running', 'shop_empty', $2::jsonb, 100, 0, 0) RETURNING id`, [`Scenario ${tag}`, JSON.stringify(steps)])
    ).rows[0].id
    const run = async () => {
      m.deliver.mockReset().mockResolvedValue({ status: 'sent' })
      await runCampaign((await getCampaign(campaign))!, 100, Date.now() + 20_000)
      return m.deliver.mock.calls.map(c => String(c[2])).filter(to => to.endsWith(`-${tag}@jeffi.test`)).map(to => to.split('-')[1]).sort()
    }
    const about = async (who: string) => (await cp.query(`SELECT company FROM ecom_campaign_contacts WHERE dataset_id = $1 AND email = $2`, [dataset.id, mail(who)])).rows.map((r: any) => r.company)
    const without = <T,>(id: string, fn: () => Promise<T>) => {
      const state = m.states.get(id)
      m.states.delete(id)
      return fn().finally(() => m.states.set(id, state))
    }

    expect(await run()).toEqual(['both', 'empty', 'flaky'])
    await cp.query(`UPDATE ecom_campaign_recipients SET sent_at = sent_at - interval '5 days' WHERE campaign_id = $1`, [campaign])
    await without(flaky, async () => {
      expect(await run()).toEqual(['both', 'empty'])
      expect(await about('flaky')).toEqual(['Shop of flaky'])
      expect((await dryRun(campaign)).first[0]).toMatchObject({ already: 2 })
    })
    expect(await run()).toEqual(['flaky'])

    // Of an owner's two shops only the one the message was about counts.
    expect(await about('both')).toEqual(['First'])
    m.states.set(second, { ...(m.states.get(second) as ShopState), needsProducts: false })
    await without(first, () => refreshDataset(dataset.id))
    expect(await about('both')).toEqual(['First'])
    m.states.set(first, { ...(m.states.get(first) as ShopState), needsProducts: false })
    await without(second, () => refreshDataset(dataset.id))
    expect(await about('both')).toEqual([])
  })
})
