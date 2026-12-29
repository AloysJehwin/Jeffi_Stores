import { describe, it, expect, vi, beforeEach } from 'vitest'

const g = vi.hoisted(() => ({ sendCloudMessage: vi.fn(), uploadMedia: vi.fn(), markMessageRead: vi.fn() }))
vi.mock('@/lib/messaging/meta-graph', () => ({
  sendCloudMessage: g.sendCloudMessage,
  uploadMedia: g.uploadMedia,
  downloadMedia: vi.fn(),
  markMessageRead: g.markMessageRead,
  MetaGraphError: class extends Error {},
}))
vi.mock('@/lib/messaging/meta-token', () => ({ reportMetaAuthError: vi.fn() }))
const o = vi.hoisted(() => ({ webmOpusToOgg: vi.fn(), oggOpusChannels: vi.fn() }))
vi.mock('@/lib/messaging/ogg-opus', () => o)

import { metaWhatsAppProviderFor } from '@/lib/shared/messaging/meta-provider'

const provider = metaWhatsAppProviderFor({ sender: '+919800000000', config: { access_token: 'tok', phone_number_id: 'PN1' } } as any)
const WEBM = Buffer.from('webm-bytes')
const OGG = Buffer.from('ogg-bytes')

beforeEach(() => {
  vi.clearAllMocks()
  g.sendCloudMessage.mockResolvedValue('wamid.out')
  g.uploadMedia.mockResolvedValue('media1')
  g.markMessageRead.mockResolvedValue(undefined)
  vi.stubGlobal('fetch', vi.fn(async () => new Response(WEBM, { status: 200 })))
})

const send = (mime: string, voice = true) => provider.sendMedia('+919876543210', { kind: 'audio', mime, filename: 'note.webm', url: 'https://x/y', voice } as any)

describe('voice notes', () => {
  it('a mono webm is remuxed to ogg and sent with voice true', async () => {
    o.webmOpusToOgg.mockReturnValue({ bytes: OGG, channels: 1 })
    await send('audio/webm;codecs=opus')
    expect(g.uploadMedia).toHaveBeenCalledWith('PN1', 'tok', OGG, 'audio/ogg', 'note.ogg')
    expect(g.sendCloudMessage.mock.calls[0][2]).toMatchObject({ type: 'audio', audio: { id: 'media1', voice: true } })
  })

  it('a stereo webm falls back to a document', async () => {
    o.webmOpusToOgg.mockReturnValue({ bytes: OGG, channels: 2 })
    await send('audio/webm')
    expect(g.uploadMedia.mock.calls[0][2]).toEqual(WEBM)
    expect(g.sendCloudMessage.mock.calls[0][2]).toMatchObject({ type: 'document' })
  })

  it('a failed remux falls back to a document', async () => {
    o.webmOpusToOgg.mockReturnValue(null)
    await send('audio/webm')
    expect(g.sendCloudMessage.mock.calls[0][2].type).toBe('document')
  })

  it('a stereo ogg is plain audio, a mono ogg a voice note', async () => {
    o.oggOpusChannels.mockReturnValue(2)
    await send('audio/ogg')
    expect(g.sendCloudMessage.mock.calls[0][2]).toMatchObject({ type: 'audio', audio: { id: 'media1' } })
    expect(g.sendCloudMessage.mock.calls[0][2].audio).not.toHaveProperty('voice')
    o.oggOpusChannels.mockReturnValue(1)
    await send('audio/ogg')
    expect(g.sendCloudMessage.mock.calls[1][2].audio.voice).toBe(true)
  })

  it('without media.voice nothing is remuxed', async () => {
    await send('audio/webm', false)
    expect(o.webmOpusToOgg).not.toHaveBeenCalled()
  })
})

describe('typing and raw sends', () => {
  it('markRead passes typing through, only for a wamid', async () => {
    await provider.markRead('wamid.in', { typing: true })
    await provider.markRead('SM1', { typing: true })
    expect(g.markMessageRead).toHaveBeenCalledTimes(1)
    expect(g.markMessageRead).toHaveBeenCalledWith('PN1', 'tok', 'wamid.in', { typing: true })
  })

  it('sendRaw adds the envelope and the reply context', async () => {
    await provider.sendRaw!('+919876543210', { type: 'location', location: { latitude: 1, longitude: 2 } }, { replyTo: 'wamid.in' })
    expect(g.sendCloudMessage.mock.calls[0][2]).toEqual({
      messaging_product: 'whatsapp', recipient_type: 'individual', to: '919876543210', type: 'location', location: { latitude: 1, longitude: 2 }, context: { message_id: 'wamid.in' },
    })
  })
})
