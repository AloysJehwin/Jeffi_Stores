import { DEMO, DEMO_IN } from '../../helpers/demo-channel'
import { describe, expect, it } from 'vitest'
import { channelApiBase, channelPagePath, channelsOfferedIn, channelWebhookPath, offeredIn, registerSalesChannel, salesChannel, sharedRouteSpecs } from '@/lib/marketplace/channels'
import { CHANNEL_LABEL, MARKETPLACE_CHANNELS, ORDER_CHANNELS, ORDER_PREFIX, isMarketplaceChannel, isOrderChannel } from '@/lib/marketplace/types'
import { MARKETPLACE_LABELS, MARKETPLACE_SOURCES, MARKETPLACE_SOURCES_SQL } from '@/lib/marketplace/sources'
import { CHANNELS, CHANNEL_INFO, CHANNEL_LOCKS } from '@/lib/channels/types'
import { parseChannel, ruleSetFor } from '@/lib/channels/registry'
import { BRAND_GATED_CHANNELS, isGatedChannel } from '@/lib/channels/brand-approvals'
import { ADMIN_SCOPES, getScopeForPath } from '@/lib/auth/scopes'
import { INDIA_ONLY_SCOPES } from '@/lib/region/country-policy'
import { CRON_JOBS } from '@/lib/shared/cron-jobs'
import { getTier } from '@/lib/shared/rate-limit'
import { requestBodyLimit } from '@/lib/shared/upload-limits'
import { PAGE_TABS } from '@/lib/admin/search/page-tabs'
import { lockedBenefits } from '@/lib/admin/plan-locked'
import { MARKETPLACE_PROVIDER } from '@/lib/integrations/resolve'
import { resolveEndpoints } from '@/lib/marketplace/endpoints'
import { imageSpec } from '@/lib/marketplace/images'
import { suggestSettlementColumns } from '@/lib/marketplace/settlements'
import { STEPS } from '@/lib/setup-guide/registry'
import { routeFor } from '@/lib/service-routing'
import { RESOLVERS } from '@/lib/setup-guide/status'

// A channel added to the description reaches every place that must know it, with no line of its own there.
const demo = 'demo' as never
// Real channels on the shared routes (eBay…) stand between the first ones and the made-up ones: left out of the lists here.
const real = new Set(sharedRouteSpecs().map(c => c.id).filter(id => id !== 'demo' && id !== 'demo_in'))
const known = <T,>(xs: readonly T[]) => xs.filter(x => !real.has(String(x)))

describe('a made-up channel in the description', () => {
  it('joins the channel lists, labels and order prefixes', () => {
    expect(known(MARKETPLACE_CHANNELS)).toEqual(['myntra', 'ajio', 'flipkart', 'demo', 'demo_in'])
    expect(known(ORDER_CHANNELS)).toEqual(['amazon', 'flipkart', 'myntra', 'ajio', 'demo', 'demo_in'])
    expect(isMarketplaceChannel('demo')).toBe(true)
    expect(isOrderChannel('demo_in')).toBe(true)
    expect(isMarketplaceChannel('nowhere')).toBe(false)
    expect(CHANNEL_LABEL).toMatchObject({ demo: 'Demo Market', demo_in: 'Demo Bazaar' })
    expect(ORDER_PREFIX).toMatchObject({ demo: 'DMO', demo_in: 'DMI' })
    expect(known(MARKETPLACE_SOURCES)).toEqual(['amazon', 'myntra', 'ajio', 'flipkart', 'demo', 'demo_in'])
    expect((MARKETPLACE_LABELS as Record<string, string>).demo).toBe('Demo Market')
    expect(MARKETPLACE_SOURCES_SQL).toBe(`(${MARKETPLACE_SOURCES.map(s => `'${s}'`).join(', ')})`)
  })

  it('has its own addresses under the shared routes', () => {
    expect(known(sharedRouteSpecs().map(c => c.id))).toEqual(['demo', 'demo_in'])
    expect(channelPagePath(DEMO)).toBe('/channels/demo')
    expect(channelApiBase(DEMO)).toBe('/api/admin/marketplaces/demo')
    expect(channelWebhookPath(DEMO)).toBe('/api/webhooks/marketplaces/demo')
    expect(channelApiBase(salesChannel('flipkart')!)).toBe('/api/admin/flipkart')
    expect(offeredIn(DEMO, false)).toBe(true)
    expect(offeredIn(DEMO_IN, false)).toBe(false)
    expect(offeredIn(DEMO_IN, true)).toBe(true)
    expect(channelsOfferedIn(false).map(c => c.id)).toContain('demo')
    expect(channelsOfferedIn(false).map(c => c.id)).not.toContain('demo_in')
    expect(channelsOfferedIn(true).map(c => c.id)).toEqual(expect.arrayContaining(['amazon', 'demo', 'demo_in']))
    // The same apps serve them as serve Flipkart's.
    const same = (host: string, path: string, old: string) => expect([path, routeFor(host, path)]).toEqual([path, routeFor(host, old)])
    same('admin-acme.jeffistores.in', '/api/admin/marketplaces/demo/console', '/api/admin/flipkart/console')
    same('acme.jeffistores.in', '/api/webhooks/marketplaces/demo', '/api/webhooks/flipkart')
    same('jeffistores.in', '/api/cron/marketplace-sync/demo', '/api/cron/flipkart-sync')
    same('admin-acme.jeffistores.in', '/admin/channels/demo', '/admin/flipkart')
  })

  it('is a channel of the alerts, changes and runs, with four job locks of its own', () => {
    expect(known(CHANNELS).slice(-2)).toEqual(['demo', 'demo_in'])
    expect(parseChannel('demo')).toBe('demo')
    expect(CHANNEL_INFO[demo]).toEqual({ label: 'Demo Market', path: '/channels/demo', readScope: 'demo:read' })
    const locks = Object.entries(CHANNEL_LOCKS).filter(([k]) => k.startsWith('demo_'))
    expect(locks.map(([k]) => k).sort()).toEqual(['demo_in_prices', 'demo_in_settlements', 'demo_in_stock', 'demo_in_sync', 'demo_prices', 'demo_settlements', 'demo_stock', 'demo_sync'])
    const all = Object.values(CHANNEL_LOCKS)
    expect(new Set(all).size).toBe(all.length)
    for (const [, n] of locks) expect(n).toBeGreaterThanOrEqual(84300000)
  })

  it('has alert rules and a brand gate', async () => {
    expect(await ruleSetFor(demo)).not.toBeNull()
    expect(isGatedChannel('demo')).toBe(true)
    expect(BRAND_GATED_CHANNELS[demo]).toBe(true)
  })

  it('has read, write and orders scopes that open its page and its shared routes', () => {
    const keys = ADMIN_SCOPES.filter(s => s.key.startsWith('demo:') || s.key.startsWith('demo_orders:')).map(s => [s.key, s.group, s.routes])
    expect(keys).toEqual([
      ['demo:read', 'Catalogue', ['/admin/channels/demo']],
      ['demo:write', 'Catalogue', ['/admin/channels/demo']],
      ['demo_orders:write', 'Orders', ['/admin/channels/demo']],
    ])
    expect(getScopeForPath('/admin/channels/demo')).toBe('demo:read')
    expect(getScopeForPath('/api/admin/marketplaces/demo/orders')).toBe('demo:read')
    expect(getScopeForPath('/api/admin/marketplaces/flipkart/orders')).toBeNull()
    expect(getScopeForPath('/api/admin/marketplaces/nope/orders')).toBeNull()
  })

  it('stays out of the India-only scopes unless it is offered in India only', () => {
    expect(INDIA_ONLY_SCOPES).not.toContain('demo:read')
    expect(INDIA_ONLY_SCOPES).toEqual(expect.arrayContaining(['demo_in:read', 'demo_in:write', 'demo_in_orders:write']))
  })

  it('gets a sync job every 10 minutes, run for stores whose plan grants its read scope', () => {
    const job = CRON_JOBS.find(j => j.id === 'demo_sync')
    expect(job).toMatchObject({ path: '/api/cron/marketplace-sync/demo', method: 'GET', intervalMs: 600_000, tenantScope: 'demo:read' })
    expect(CRON_JOBS.find(j => j.id === 'demo_in_sync')?.startDelayMs).toBe(job!.startDelayMs + 15_000)
  })

  it('is let through the push limit and the upload limit like the first ones', () => {
    expect(getTier('/api/webhooks/marketplaces/demo')?.max).toBe(getTier('/api/webhooks/flipkart')?.max)
    expect(requestBodyLimit('/api/admin/marketplaces/demo/listings')).toBe(requestBodyLimit('/api/admin/flipkart/listings'))
    expect(requestBodyLimit('/api/admin/marketplaces/demo/settlements/import')).toBe(requestBodyLimit('/api/admin/flipkart/settlements/import'))
  })

  it('has a search entry, a locked-page text and its credentials provider', () => {
    expect(PAGE_TABS['/admin/channels/demo']).toEqual(PAGE_TABS['/admin/flipkart'])
    expect(lockedBenefits('demo:read')).toEqual(lockedBenefits('flipkart:read'))
    expect(MARKETPLACE_PROVIDER[demo]).toBe('demo_seller')
  })

  it('has a setup step after the first marketplaces, read as theirs are', async () => {
    const ids = STEPS.filter(x => x.section === 'marketplaces').map(x => x.id)
    expect(known(ids.slice(ids.indexOf('flipkart'), ids.indexOf('flipkart') + 5))).toEqual(['flipkart', 'demo', 'demo_in'])
    expect(STEPS.find(x => x.id === 'demo')).toMatchObject({ title: 'Demo Market', scope: 'demo:read', href: '/admin/channels/demo', connect: '/admin/channels/demo?connect=1', optional: true })
    const ctx = { marketplace: async (c: string) => (c === 'demo' ? { mode: 'sandbox' } : null), alerts: async () => [] }
    expect(await RESOLVERS.demo(ctx as never)).toMatchObject({ status: 'in_progress' })
    expect(await RESOLVERS.demo_in(ctx as never)).toMatchObject({ status: 'todo' })
  })

  it('starts from neutral endpoints, photo rules and payout columns', () => {
    const ep = resolveEndpoints(demo, { mode: 'live' }, {})
    expect(ep.headers.pushToken).toBe('x-push-token')
    expect(ep.paths.inventory).toBe('')
    expect(imageSpec(demo)).toMatchObject({ maxImages: 12, publicUrls: true })
    expect(suggestSettlementColumns(demo, ['Order ID', 'Net Amount']).net).toBe('Net Amount')
  })

  it('refuses an id the database would not take', () => {
    expect(() => registerSalesChannel({ ...DEMO, id: 'Demo-1' })).toThrow(/small letters/)
    expect(() => registerSalesChannel({ ...DEMO, id: 'a_channel_too_long' })).toThrow(/2 to 16/)
  })
})
