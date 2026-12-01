import { describe, it, expect, vi, beforeEach } from 'vitest'

const g = vi.hoisted(() => ({ sendCloudMessage: vi.fn() }))
vi.mock('@/lib/messaging/meta-graph', () => ({
  sendCloudMessage: g.sendCloudMessage,
  uploadMedia: vi.fn(),
  downloadMedia: vi.fn(),
  markMessageRead: vi.fn(),
  MetaGraphError: class extends Error {},
}))

const t = vi.hoisted(() => ({ report: vi.fn() }))
vi.mock('@/lib/messaging/meta-token', () => ({ reportMetaAuthError: t.report }))

import { metaWhatsAppProvider, metaWhatsAppProviderFor } from '@/lib/shared/messaging/meta-provider'
import { withReplyContext, cloudReaction } from '@/lib/shared/messaging/reply-context'

const provider = metaWhatsAppProviderFor({ sender: '+919800000000', config: { access_token: 'tok', phone_number_id: 'PN1' } } as any)

beforeEach(() => {
  vi.clearAllMocks()
  g.sendCloudMessage.mockResolvedValue('wamid.out')
})

describe('meta provider replies and reactions', () => {
  it('sendText quotes a wamid through context.message_id', async () => {
    await provider.sendText('+919876543210', 'on its way', { replyTo: 'wamid.in' })
    const [phoneId, token, body] = g.sendCloudMessage.mock.calls[0]
    expect([phoneId, token]).toEqual(['PN1', 'tok'])
    expect(body).toMatchObject({ type: 'text', text: { body: 'on its way' }, context: { message_id: 'wamid.in' } })
  })

  it('sendText has no context without replyTo, or when replyTo is not a wamid', async () => {
    await provider.sendText('+919876543210', 'hi')
    await provider.sendText('+919876543210', 'hi', { replyTo: 'SM123' })
    expect(g.sendCloudMessage.mock.calls[0][2]).not.toHaveProperty('context')
    expect(g.sendCloudMessage.mock.calls[1][2]).not.toHaveProperty('context')
  })

  it('sendReaction posts a reaction payload; an empty emoji removes it', async () => {
    await provider.sendReaction!('+919876543210', 'wamid.in', '\u{1F44D}')
    await provider.sendReaction!('+919876543210', 'wamid.in', '')
    expect(g.sendCloudMessage.mock.calls[0][2]).toEqual({
      messaging_product: 'whatsapp', recipient_type: 'individual', to: '919876543210', type: 'reaction', reaction: { message_id: 'wamid.in', emoji: '\u{1F44D}' },
    })
    expect(g.sendCloudMessage.mock.calls[1][2].reaction).toEqual({ message_id: 'wamid.in', emoji: '' })
  })
})

describe('a rejected store token', () => {
  it('a store number\'s failed send is reported (to flag the link) and still throws; the platform number is not', async () => {
    const err = Object.assign(new Error('Session has expired'), { code: 190 })
    g.sendCloudMessage.mockRejectedValue(err)
    await expect(provider.sendText('+919876543210', 'hi')).rejects.toBe(err)
    expect(t.report).toHaveBeenCalledWith(err)
    t.report.mockClear()
    vi.stubEnv('META_WHATSAPP_TOKEN', 'p')
    vi.stubEnv('META_WHATSAPP_PHONE_NUMBER_ID', 'PN0')
    await expect(metaWhatsAppProvider.sendText('+919876543210', 'hi')).rejects.toBe(err)
    expect(t.report).not.toHaveBeenCalled()
    vi.unstubAllEnvs()
  })
})

describe('reply-context helpers', () => {
  it('withReplyContext leaves the message alone without a wamid', () => {
    const m = { type: 'text' }
    expect(withReplyContext(m, null)).toBe(m)
    expect(withReplyContext(m, 'wamid.x')).toEqual({ type: 'text', context: { message_id: 'wamid.x' } })
  })
  it('cloudReaction strips the plus from the number', () => {
    expect(cloudReaction('+9198', 'wamid.x', 'x').to).toBe('9198')
  })
})
