import { describe, it, expect, vi, beforeEach } from 'vitest'

const { on, chatAt } = vi.hoisted(() => ({ on: vi.fn(), chatAt: vi.fn() }))
vi.mock('server-only', () => ({}))
vi.mock('@/lib/shared/ai-client', () => ({ aiChatAt: chatAt }))
vi.mock('@/lib/ai/enrichment', async orig => ({ ...(await orig<typeof import('@/lib/ai/enrichment')>()), assertEnrichmentOn: on }))

import { aiEnrich, EnrichmentOffError } from '@/lib/ai/enrich-client'

const req = { messages: [{ role: 'user' as const, content: 'Shoe' }] }

beforeEach(() => {
  vi.clearAllMocks()
  on.mockResolvedValue(undefined)
})

describe('aiEnrich', () => {
  it('refuses before any gateway call while the store has enrichment off', async () => {
    on.mockRejectedValueOnce(new EnrichmentOffError())
    await expect(aiEnrich(req)).rejects.toBeInstanceOf(EnrichmentOffError)
    expect(chatAt).not.toHaveBeenCalled()
  })

  it('calls /v1/enrich with the enrichment feature and model hint', async () => {
    chatAt.mockResolvedValueOnce({ content: 'ok' })
    expect(await aiEnrich({ ...req, feature: 'product_copy' })).toEqual({ content: 'ok' })
    expect(chatAt).toHaveBeenCalledWith('/v1/enrich', { ...req, feature: 'product_copy', modelHint: 'enrich' })
    await aiEnrich(req)
    expect(chatAt.mock.calls[1][1].feature).toBe('enrichment')
  })

  it("maps the gateway's enrichment_off refusal to EnrichmentOffError", async () => {
    chatAt.mockRejectedValueOnce(new Error('AI gateway HTTP 403: {"error":"off","code":"enrichment_off"}'))
    await expect(aiEnrich(req)).rejects.toBeInstanceOf(EnrichmentOffError)
    chatAt.mockRejectedValueOnce(new Error('AI gateway HTTP 503: busy'))
    await expect(aiEnrich(req)).rejects.toThrow('HTTP 503')
  })
})
