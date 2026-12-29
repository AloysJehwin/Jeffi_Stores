// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// The links after a site goes live: the live link at once, the claim link a minute after it has gone, never both in
// the same second; a link that did not go is on the timeline, the claim link itself never.

const h = vi.hoisted(() => ({
  sends: [] as { template: string; url: string }[],
  events: [] as { kind: string; data: any }[],
  outcome: {} as Record<string, unknown>,
}))

vi.mock('@controller/lib/outreach/whatsapp', () => ({
  sendOutreachTemplate: async (_id: string, input: { template: string; url: string }) => {
    h.sends.push({ template: input.template, url: input.url })
    return h.outcome[input.template] ?? { ok: true, mode: 'sent', messageId: 'm1', providerMessageId: null }
  },
}))
vi.mock('@controller/lib/outreach/events', () => ({ recordEvent: async (_c: string, kind: string, o: { data?: unknown }) => void h.events.push({ kind, data: o?.data }) }))

import { CLAIM_AFTER_MS, sendPublishLinks } from '@controller/lib/outreach/build/publish-links'

const URLS = { liveUrl: 'https://site-sample-bakes.example.com', claimUrl: 'https://ecom.example.com/claim/made-up-token' }
const O = { actor: 'agent', callId: 'call-1' }

beforeEach(() => {
  vi.useFakeTimers()
  h.sends = []
  h.events = []
  h.outcome = {}
})
afterEach(() => vi.useRealTimers())

describe('sendPublishLinks', () => {
  it('sends the live link now and the claim link a minute later', async () => {
    expect(await sendPublishLinks('c1', URLS, O)).toEqual({ sent: true, failed: [] })
    expect(h.sends.map(s => s.template)).toEqual(['site_live'])
    await vi.advanceTimersByTimeAsync(CLAIM_AFTER_MS - 1000)
    expect(h.sends).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1000)
    expect(h.sends.map(s => s.template)).toEqual(['site_live', 'claim'])
    expect(h.events).toEqual([])
  })

  it('holds the claim link when the live one did not go, and puts both on the timeline', async () => {
    h.outcome.site_live = { ok: false, reason: 'failed', error: 'provider down' }
    const r = await sendPublishLinks('c1', URLS, O)
    expect(r.sent).toBe(false)
    expect(r.failed.map(f => f.template)).toEqual(['site_live', 'claim'])
    await vi.advanceTimersByTimeAsync(CLAIM_AFTER_MS * 2)
    expect(h.sends.map(s => s.template)).toEqual(['site_live'])
    expect(h.events).toHaveLength(1)
    expect(h.events[0].kind).toBe('publish_links_failed')
  })

  it('records a claim link that failed later without the link itself', async () => {
    h.outcome.claim = { ok: false, reason: 'failed', error: `refused ${URLS.claimUrl}` }
    await sendPublishLinks('c1', URLS, O)
    await vi.advanceTimersByTimeAsync(CLAIM_AFTER_MS)
    expect(h.events).toHaveLength(1)
    expect(h.events[0].data.failed).toEqual([{ template: 'claim', reason: 'failed', error: 'refused [claim link]' }])
    expect(JSON.stringify(h.events)).not.toContain('made-up-token')
  })

  it('sends only the live link when there is no claim link', async () => {
    await sendPublishLinks('c1', { liveUrl: URLS.liveUrl }, O)
    await vi.advanceTimersByTimeAsync(CLAIM_AFTER_MS)
    expect(h.sends.map(s => s.template)).toEqual(['site_live'])
  })
})
