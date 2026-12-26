import { describe, it, expect, vi, beforeEach } from 'vitest'

const runChannelAlerts = vi.fn(async () => ({ findings: 0, created: 0, resolved: 0, notified: 0 }))
vi.mock('@/lib/channels/alerts-engine', () => ({ runChannelAlerts }))
vi.mock('@/lib/channels/sync-run', () => ({
  errorText: (e: unknown) => (e instanceof Error ? e.message : String(e)),
  withChannelLock: async (_c: string, _k: string, _l: string, fn: (ctx: any) => Promise<void>) => {
    await fn({ step: async () => 0, counts: {}, errors: [] })
    return { status: 'ok', counts: {}, errors: [] }
  },
}))
vi.mock('@/lib/integrations/resolve', () => ({ resolveMarketplaceCreds: async () => ({ mode: 'live', fields: {} }) }))
vi.mock('@/lib/shared/db', () => ({ queryOne: async () => null }))
vi.mock('@/lib/marketplace/alerts', () => ({ marketplaceRules: (c: string) => ({ channel: c }) }))
vi.mock('@/lib/marketplace/ingest', () => ({ processEvents: vi.fn(), recordEvents: vi.fn(), retryPendingEvents: vi.fn() }))
vi.mock('@/lib/marketplace/listings', () => ({ pollListingTasks: vi.fn() }))
vi.mock('@/lib/marketplace/settlements', () => ({ pullDueSettlements: vi.fn() }))
vi.mock('@/lib/marketplace/stock', () => ({ pushMarketplaceStock: async () => null }))
const adapter: Record<string, any> = {}
vi.mock('@/lib/marketplace/registry', () => ({ getAdapter: () => adapter }))

const finding = { rule: 'own', key: 'own:1', severity: 'warning', title: 'Own alert', message: 'From the channel.' }

describe('a channel\'s own step at the end of the sync', () => {
  beforeEach(() => {
    runChannelAlerts.mockClear()
    for (const k of Object.keys(adapter)) delete adapter[k]
  })

  it('reports its counts and its findings join the alert run', async () => {
    adapter.afterSync = async () => ({ counts: { prices_sent: 4 }, findings: [finding] })
    const { runMarketplaceSync } = await import('@/lib/marketplace/sync')
    const r: any = await runMarketplaceSync('flipkart')
    expect(r.own).toEqual({ counts: { prices_sent: 4 }, findings: [finding] })
    expect(runChannelAlerts).toHaveBeenCalledWith({ channel: 'flipkart' }, undefined, [finding])
  })

  it('a failing step is reported and the alerts still run; channels without one change nothing', async () => {
    adapter.afterSync = async () => {
      throw new Error('eBay is down')
    }
    const { runMarketplaceSync } = await import('@/lib/marketplace/sync')
    expect(((await runMarketplaceSync('flipkart')) as any).own).toEqual({ error: 'eBay is down' })
    expect(runChannelAlerts).toHaveBeenLastCalledWith({ channel: 'flipkart' }, undefined, [])
    delete adapter.afterSync
    expect(((await runMarketplaceSync('flipkart')) as any).own).toBeNull()
  })
})
