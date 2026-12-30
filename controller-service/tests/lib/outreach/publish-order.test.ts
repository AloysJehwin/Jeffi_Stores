import { describe, it, expect, vi, beforeEach } from 'vitest'

// site.published wakes a run that waits to send the live link itself: it must come after our own links went (or were
// held, or failed), so that run sees them sent and sends no second claim link, which would void the first.
const h = vi.hoisted(() => ({ order: [] as string[], emit: vi.fn(), send: vi.fn(), alert: vi.fn(), quota: vi.fn(), publishOrQueue: vi.fn(), publish: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/engine', () => ({ emitSiteEvent: h.emit }))
vi.mock('@controller/lib/outreach/build/publish-links', () => ({ sendPublishLinks: h.send, alertLinksNotSent: h.alert, sendTemplate: vi.fn() }))
vi.mock('@controller/lib/outreach/agent/guards', () => ({ sendQuota: h.quota }))
vi.mock('@controller/lib/outreach/agent/limits', () => ({ effectiveLimits: () => ({}) }))
vi.mock('@controller/lib/outreach/build', () => ({ OutreachBuildError: class extends Error {}, publishOrQueue: h.publishOrQueue, publish: h.publish }))
vi.mock('@controller/lib/outreach/events', () => ({ recordEvent: vi.fn(async () => {}) }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: vi.fn(async () => ({ rows: [], rowCount: 1 })) }) }))
vi.mock('@controller/lib/outreach/agent/site-state', () => ({ siteLive: vi.fn(async () => false), siteOf: vi.fn(async () => null), previewSent: vi.fn(), siteLinkSent: vi.fn(), testSince: vi.fn() }))
vi.mock('@controller/lib/outreach/build/state', async orig => ({
  ...(await orig<typeof import('@controller/lib/outreach/build/state')>()),
  withContact: async (_id: string, fn: (c: unknown, tx: unknown) => unknown) => fn({ id: 'c1', extra: { build: { publishWhenReady: true, builtAt: '2026-12-30T00:00:00Z' } } }, {}),
  writeExtra: vi.fn(async () => {}),
}))

import { publishSite } from '@controller/lib/outreach/agent/tools/showcase'
import { publishWhenBuilt } from '@controller/lib/outreach/build/auto-publish'

const ctx = () => ({ channel: 'voice', job: null, call: null, run: null, language: 'en', now: new Date('2026-12-30T06:00:00Z'), actor: 'voice', limits: {}, scriptVersion: 't', contact: { id: 'c1', status: 'interested', consent_whatsapp_at: '2026-12-30T05:00:00Z', extra: {}, showcase_site_id: 's1' } }) as any
const emitted = async () => vi.waitFor(() => expect(h.emit).toHaveBeenCalledWith('c1', 'site.published', ...(h.emit.mock.calls[0]?.slice(2) ?? [])))

beforeEach(() => {
  vi.clearAllMocks()
  h.order.length = 0
  h.emit.mockImplementation(async () => (h.order.push('event'), { resumed: 0 }))
  h.send.mockImplementation(async () => (h.order.push('links'), { sent: true, failed: [] }))
  h.alert.mockImplementation(async () => void h.order.push('held'))
  h.quota.mockResolvedValue(null)
  h.publishOrQueue.mockResolvedValue({ liveUrl: 'https://x', design: 'sketch' })
  h.publish.mockResolvedValue({ liveUrl: 'https://x', design: 'full' })
})

describe('site.published comes after the live links', () => {
  it('publishSite: links first, then the event', async () => {
    await publishSite.run(ctx(), {})
    await emitted()
    expect(h.order).toEqual(['links', 'event'])
  })

  it('publishSite: the event still goes when the links failed or were held', async () => {
    h.send.mockImplementationOnce(async () => (h.order.push('links'), Promise.reject(new Error('down'))))
    await publishSite.run(ctx(), {})
    await emitted()
    expect(h.order).toEqual(['links', 'event'])
    h.order.length = 0
    h.emit.mockClear()
    h.quota.mockResolvedValueOnce('template_limit')
    await publishSite.run(ctx(), {})
    await emitted()
    expect(h.order).toEqual(['held', 'event'])
  })

  it('a design that ends goes live: links first, then the event; held links too', async () => {
    await publishWhenBuilt('c1')
    await emitted()
    expect(h.order).toEqual(['links', 'event'])
    h.order.length = 0
    h.emit.mockClear()
    h.quota.mockResolvedValueOnce('template_limit')
    await publishWhenBuilt('c1')
    await emitted()
    expect(h.order).toEqual(['held', 'event'])
  })
})
