import { vi, describe, it, expect, beforeEach } from 'vitest'

const mockFetch = vi.fn()
global.fetch = mockFetch

vi.mock('@/lib/tenancy/tenant-context', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/tenancy/tenant-context')>()),
  resolveTenantId: vi.fn(async () => null),
}))
// The real call-hold runs; billing's hold and settle are the seam.
vi.mock('@/lib/ai/billing', async importOriginal => {
  const real = await importOriginal<typeof import('@/lib/ai/billing')>()
  return { AiWalletError: real.AiWalletError, preauthorize: vi.fn(), settle: vi.fn() }
})

import { aiChat, aiEmbed, aiOcr, __resetAiClientState } from '@/lib/shared/ai-client'
import { preauthorize, settle, AiWalletError } from '@/lib/ai/billing'

const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) })
const reply = (extra: object = {}) => ok({ content: 'x', provider: 'ollama', model: 'm', latencyMs: 1, fallbackUsed: false, ...extra })

beforeEach(() => {
  mockFetch.mockReset()
  vi.mocked(preauthorize).mockReset().mockResolvedValue({ usageId: 'u1', priceInr: 0.1 })
  vi.mocked(settle).mockReset().mockResolvedValue(undefined)
  __resetAiClientState()
})

describe('aiChat wallet hold', () => {
  it('holds before the call and settles token units and the gateway cost under the caller feature', async () => {
    mockFetch.mockResolvedValueOnce(reply({ model: 'gemma3:4b', latencyMs: 9, cache: null, usage: { promptTokens: 1500, completionTokens: 500, costInr: 0.04 } }))
    await aiChat({ messages: [{ role: 'user', content: 'hi' }], feature: 'social_caption', maxTokens: 200 })
    expect(preauthorize).toHaveBeenCalledWith({
      feature: 'social_caption',
      capability: 'text',
      provider: 'auto',
      model: 'auto',
      estimateUnits: [
        { type: 'token_1k_in', qty: 0.001 },
        { type: 'token_1k_out', qty: 0.2 },
      ],
    })
    expect(settle).toHaveBeenCalledWith('u1', {
      provider: 'ollama',
      model: 'gemma3:4b',
      units: [
        { type: 'token_1k_in', qty: 1.5 },
        { type: 'token_1k_out', qty: 0.5 },
      ],
      costInr: 0.04,
      latencyMs: 9,
      cache: null,
      status: 'ok',
      error: undefined,
      costMetered: true,
    })
  })

  it('treats a missing usage block as zero and defaults the feature to text', async () => {
    mockFetch.mockResolvedValueOnce(reply())
    await aiChat({ messages: [{ role: 'user', content: 'hi' }] })
    expect(vi.mocked(preauthorize).mock.calls[0][0]).toMatchObject({ feature: 'text' })
    expect(vi.mocked(settle).mock.calls[0][1]).toMatchObject({ costInr: 0, units: [{ qty: 0 }, { qty: 0 }] })
  })

  it('takes no hold with billing: false', async () => {
    mockFetch.mockResolvedValueOnce(reply())
    await aiChat({ messages: [{ role: 'user', content: 'hi' }], billing: false })
    expect(preauthorize).not.toHaveBeenCalled()
    expect(settle).not.toHaveBeenCalled()
  })

  it('refuses before the gateway when the wallet cannot cover the hold', async () => {
    vi.mocked(preauthorize).mockRejectedValueOnce(new AiWalletError('short', 0, 1))
    await expect(aiChat({ messages: [{ role: 'user', content: 'hi' }] })).rejects.toBeInstanceOf(AiWalletError)
    expect(mockFetch).not.toHaveBeenCalled()
    expect(settle).not.toHaveBeenCalled()
  })

  it('refunds the hold when the gateway fails', async () => {
    mockFetch.mockResolvedValueOnce({ ok: false, status: 502, json: async () => ({}), text: async () => 'down' })
    await expect(aiChat({ messages: [{ role: 'user', content: 'hi' }] })).rejects.toThrow('HTTP 502')
    expect(settle).toHaveBeenCalledWith('u1', { units: [], costInr: 0, status: 'failed', error: 'AI gateway HTTP 502: down', costMetered: true })
  })

  it('returns the answer when settling fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.mocked(settle).mockRejectedValueOnce(new Error('db down'))
    mockFetch.mockResolvedValueOnce(reply({ content: 'kept' }))
    expect((await aiChat({ messages: [{ role: 'user', content: 'hi' }] })).content).toBe('kept')
    expect(warn).toHaveBeenCalledWith('[ai-billing] settle failed:', 'db down')
    warn.mockRestore()
  })

  it('does not send feature or billing to the gateway as unknown fields only', async () => {
    mockFetch.mockResolvedValueOnce(reply())
    await aiChat({ messages: [{ role: 'user', content: 'hi' }], feature: 'product_copy' })
    expect(JSON.parse(mockFetch.mock.calls[0][1].body).messages).toHaveLength(1)
  })
})

describe('aiEmbed wallet hold', () => {
  it('settles embed tokens', async () => {
    mockFetch.mockResolvedValueOnce(ok({ embeddings: [[0.1]], model: 'nomic-embed-text', usage: { promptTokens: 2000, costInr: 0.01 } }))
    expect(await aiEmbed('hello')).toEqual([[0.1]])
    expect(vi.mocked(preauthorize).mock.calls[0][0]).toMatchObject({ feature: 'embed', capability: 'embed' })
    expect(settle).toHaveBeenCalledWith('u1', expect.objectContaining({ status: 'ok', units: [{ type: 'token_1k_in', qty: 2 }], costInr: 0.01 }))
  })
})

describe('aiOcr wallet hold', () => {
  it('bills a read under its feature as one vision call and refunds an unread one', async () => {
    mockFetch.mockResolvedValueOnce(ok({ ok: true, text: 'invoice' }))
    expect(await aiOcr('cGRm', 'application/pdf', { feature: 'wa_inbox_vision' })).toMatchObject({ ok: true, text: 'invoice' })
    expect(vi.mocked(preauthorize).mock.calls[0][0]).toMatchObject({ feature: 'wa_inbox_vision', capability: 'vision', estimateUnits: [{ type: 'call', qty: 1 }] })
    expect(settle).toHaveBeenCalledWith('u1', expect.objectContaining({ status: 'ok', provider: 'ollama', model: 'paddleocr', units: [{ type: 'call', qty: 1 }] }))

    vi.mocked(settle).mockClear()
    mockFetch.mockResolvedValueOnce(ok({ ok: false, error: 'blank page' }))
    expect(await aiOcr('cGRm', 'application/pdf', { feature: 'wa_inbox_vision' })).toMatchObject({ ok: false })
    expect(settle).toHaveBeenCalledWith('u1', expect.objectContaining({ status: 'failed', error: 'blank page' }))
  })

  it('reads as not ok without calling the gateway when the wallet is short, and takes no hold without a feature', async () => {
    vi.mocked(preauthorize).mockRejectedValueOnce(new AiWalletError('short', 0, 1))
    expect(await aiOcr('cGRm', 'application/pdf', { feature: 'wa_inbox_vision' })).toMatchObject({ ok: false })
    expect(mockFetch).not.toHaveBeenCalled()
    mockFetch.mockResolvedValueOnce(ok({ ok: true, text: 'kyb' }))
    await aiOcr('cGRm', 'application/pdf')
    expect(preauthorize).toHaveBeenCalledTimes(1)
  })
})
