import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({
  query: vi.fn(),
  record: vi.fn(),
  suppressed: vi.fn(),
  capture: vi.fn(),
  windowOpen: vi.fn(),
  direct: vi.fn(),
  flags: vi.fn(),
  gate: vi.fn(),
  debit: vi.fn(),
  sender: vi.fn(),
  cloud: vi.fn(),
  interactive: vi.fn(),
}))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: (...a: unknown[]) => h.query(...a) }) }))
vi.mock('@controller/lib/outreach/events', () => ({ recordEvent: (...a: unknown[]) => h.record(...a) }))
vi.mock('@controller/lib/outreach/suppress', () => ({ isSuppressed: (...a: unknown[]) => h.suppressed(...a) }))
vi.mock('@controller/lib/outreach/whatsapp', () => ({ captureMode: () => h.capture(), windowOpen: (...a: unknown[]) => h.windowOpen(...a) }))
vi.mock('@/lib/shared/whatsapp', () => ({ sendWhatsAppDirect: (...a: unknown[]) => h.direct(...a) }))
vi.mock('@/lib/catalog/site-controls', () => ({ getFeatureFlags: () => h.flags() }))
vi.mock('@/lib/shared/messaging/billing', () => ({ messagingGateAllows: (...a: unknown[]) => h.gate(...a), debitMessageEstimate: (...a: unknown[]) => h.debit(...a) }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ billingTenantId: async () => 'tenant-1' }))
vi.mock('@/lib/messaging/tenant-senders', () => ({ getTenantSender: (...a: unknown[]) => h.sender(...a), PLATFORM_TENANT_ID: '00000000-0000-0000-0000-000000000000' }))
vi.mock('@/lib/whatsapp/interactive', () => ({ cloudInteractive: (...a: unknown[]) => h.interactive(...a) }))
vi.mock('@/lib/messaging/meta-graph', () => ({ sendCloudMessage: (...a: unknown[]) => h.cloud(...a) }))
vi.mock('@controller/lib/team-whatsapp/timeline', () => import('../team-timeline-stub'))

import { mimeFor, numbered, sendWaButtons, sendWaMedia } from '@controller/lib/outreach/workflows/nodes/wa-send'

const NOW = new Date('2026-12-02T06:00:00.000Z')
const CONTACT = { id: 'c1', phone: '+919876543210', status: 'interested', opted_out_at: null, consent_whatsapp_at: '2026-11-01T00:00:00Z', wa_window_expires_at: '2026-12-03T00:00:00Z' } as any
const media = { kind: 'image' as const, url: 'https://cdn.example.com/a.png', caption: 'Look' }

beforeEach(() => {
  vi.clearAllMocks()
  h.query.mockResolvedValue({ rows: [{ id: 'msg-1' }] })
  h.suppressed.mockResolvedValue(false)
  h.capture.mockReturnValue(false)
  h.windowOpen.mockReturnValue(true)
  h.direct.mockResolvedValue('sid-1')
  h.flags.mockResolvedValue({ whatsappEnabled: true })
  h.gate.mockResolvedValue(true)
  h.sender.mockResolvedValue(null)
  h.cloud.mockResolvedValue('wamid-1')
  h.interactive.mockImplementation((to: string, i: unknown) => ({ to, i }))
})

describe('the gates', () => {
  it('refuses an opted-out, suppressed, no-consent or out-of-window contact before anything is sent', async () => {
    expect(await sendWaMedia({ ...CONTACT, opted_out_at: 'x' }, media, 'a', NOW)).toEqual({ ok: false, error: 'opted_out' })
    expect(await sendWaMedia({ ...CONTACT, status: 'opted_out' }, media, 'a', NOW)).toEqual({ ok: false, error: 'opted_out' })
    expect(await sendWaMedia({ ...CONTACT, status: 'suppressed' }, media, 'a', NOW)).toEqual({ ok: false, error: 'suppressed' })
    h.suppressed.mockResolvedValueOnce(true)
    expect(await sendWaMedia(CONTACT, media, 'a', NOW)).toEqual({ ok: false, error: 'suppressed' })
    expect(await sendWaMedia({ ...CONTACT, consent_whatsapp_at: null }, media, 'a', NOW)).toEqual({ ok: false, error: 'no_consent' })
    h.windowOpen.mockReturnValue(false)
    expect(await sendWaMedia(CONTACT, media, 'a', NOW)).toEqual({ ok: false, error: 'window_closed' })
    expect(await sendWaButtons(CONTACT, 'Q', ['Yes'], 'a', NOW)).toEqual({ ok: false, error: 'window_closed' })
    expect(h.direct).not.toHaveBeenCalled()
    expect(h.cloud).not.toHaveBeenCalled()
  })
})

describe('sendWaMedia', () => {
  it('captures instead of sending in test mode, and records the message and the event', async () => {
    h.capture.mockReturnValue(true)
    expect(await sendWaMedia(CONTACT, media, 'workflow:w1', NOW)).toEqual({ ok: true, mode: 'captured', messageId: 'msg-1' })
    expect(h.direct).not.toHaveBeenCalled()
    expect(h.query.mock.calls[0][1]).toEqual(['c1', 'Look', null, 'captured'])
    expect(h.record).toHaveBeenCalledWith('c1', 'whatsapp_out', expect.objectContaining({ actor: 'workflow:w1', data: expect.objectContaining({ kind: 'image', mode: 'captured', to: '+919876543210' }) }))
  })

  it('sends through the platform sender with the right type and records the provider id', async () => {
    expect(await sendWaMedia(CONTACT, { kind: 'document', url: 'https://cdn.example.com/menu.pdf?x=1', filename: 'menu.pdf' }, 'a', NOW)).toEqual({ ok: true, mode: 'sent', messageId: 'msg-1' })
    expect(h.direct).toHaveBeenCalledWith({ phone: '+919876543210', media: { kind: 'document', mime: 'application/pdf', url: 'https://cdn.example.com/menu.pdf?x=1', filename: 'menu.pdf' }, kind: 'outreach', audience: 'customer' })
    expect(h.query.mock.calls[0][1]).toEqual(['c1', '[menu.pdf]', 'sid-1', 'sent'])
  })

  it('reports a provider that did not send', async () => {
    h.direct.mockResolvedValue(null)
    expect(await sendWaMedia(CONTACT, media, 'a', NOW)).toEqual({ ok: false, error: 'send_failed' })
    expect(h.query.mock.calls[0][1][3]).toBe('failed')
  })

  it('mimeFor goes by the file name, then the link, then the kind', () => {
    expect(mimeFor('image', 'https://x.example.com/a.PNG')).toBe('image/png')
    expect(mimeFor('image', 'https://x.example.com/a')).toBe('image/jpeg')
    expect(mimeFor('document', 'https://x.example.com/dl?id=1', 'sheet.xlsx')).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    expect(mimeFor('document', 'https://x.example.com/dl')).toBe('application/pdf')
  })
})

describe('sendWaButtons', () => {
  it('captures in test mode, with the buttons listed in the stored text', async () => {
    h.capture.mockReturnValue(true)
    expect(await sendWaButtons(CONTACT, 'Happy?', ['Yes', 'No'], 'a', NOW)).toEqual({ ok: true, mode: 'captured', messageId: 'msg-1' })
    expect(h.query.mock.calls[0][1][1]).toBe('Happy?\n▫ Yes\n▫ No')
    expect(h.cloud).not.toHaveBeenCalled()
  })

  it('shows real reply buttons on a Meta number, charged like any send', async () => {
    h.sender.mockResolvedValue({ provider: 'meta', config: { access_token: 'tok', phone_number_id: 'pn1' } })
    expect(await sendWaButtons(CONTACT, 'Happy?', ['Yes', 'No'], 'a', NOW)).toEqual({ ok: true, mode: 'sent', messageId: 'msg-1', via: 'meta' })
    expect(h.interactive).toHaveBeenCalledWith('+919876543210', { type: 'button', body: 'Happy?', buttons: ['Yes', 'No'] })
    expect(h.cloud).toHaveBeenCalledWith('pn1', 'tok', expect.anything())
    expect(h.debit).toHaveBeenCalledWith({ channel: 'whatsapp', providerSid: 'wamid-1', provider: 'meta' })
    expect(h.direct).not.toHaveBeenCalled()
  })

  it('falls back to numbered lines where the number cannot show buttons', async () => {
    h.sender.mockResolvedValue({ provider: 'aws', config: {} })
    const r = await sendWaButtons(CONTACT, 'Happy?', ['Yes', 'No'], 'a', NOW)
    expect(r).toMatchObject({ ok: true, via: 'text' })
    expect(h.direct).toHaveBeenCalledWith({ phone: '+919876543210', text: numbered('Happy?', ['Yes', 'No']), kind: 'outreach', audience: 'customer' })
    expect(numbered('Happy?', ['Yes', 'No'])).toBe('Happy?\n\n1. Yes\n2. No\n\nReply with a number or the option.')
    expect(h.cloud).not.toHaveBeenCalled()
  })

  it('stops when WhatsApp is switched off or the wallet is blocked', async () => {
    h.flags.mockResolvedValueOnce({ whatsappEnabled: false })
    expect(await sendWaButtons(CONTACT, 'Q', ['Yes'], 'a', NOW)).toEqual({ ok: false, error: 'whatsapp_off' })
    h.gate.mockResolvedValueOnce(false)
    expect(await sendWaButtons(CONTACT, 'Q', ['Yes'], 'a', NOW)).toEqual({ ok: false, error: 'wallet_blocked' })
    expect(h.cloud).not.toHaveBeenCalled()
    expect(h.direct).not.toHaveBeenCalled()
  })

  it('reports a Meta error as not sent', async () => {
    h.sender.mockResolvedValue({ provider: 'meta', config: { access_token: 'tok', phone_number_id: 'pn1' } })
    h.cloud.mockRejectedValue(new Error('131047'))
    expect(await sendWaButtons(CONTACT, 'Q', ['Yes'], 'a', NOW)).toEqual({ ok: false, error: 'send_failed' })
  })
})

describe('an owner contact', () => {
  const OWNER = { ...CONTACT, kind: 'owner', program: 'owners' } as any

  it("gets media on the platform's ecom number", async () => {
    await sendWaMedia(OWNER, media, 'a', NOW)
    expect(h.direct).toHaveBeenCalledWith(expect.objectContaining({ audience: 'ecom' }))
  })

  it('gets buttons as numbered text on the ecom number, never through a store sender or the Meta path', async () => {
    h.sender.mockResolvedValue({ provider: 'meta', config: { access_token: 't', phone_number_id: 'p' } })
    const r = await sendWaButtons(OWNER, 'Link WhatsApp now?', ['Yes', 'Later'], 'a', NOW)
    expect(r).toMatchObject({ ok: true, via: 'text' })
    expect(h.direct).toHaveBeenCalledWith({ phone: '+919876543210', text: numbered('Link WhatsApp now?', ['Yes', 'Later']), kind: 'outreach', audience: 'ecom' })
    expect(h.cloud).not.toHaveBeenCalled()
    expect(h.sender).not.toHaveBeenCalled()
  })
})

describe('a sender override (the node’s "Send from")', () => {
  const OWNER = { ...CONTACT, kind: 'owner', program: 'owners' } as any

  it('platform sends a lead’s media on the ecom number, store sends an owner’s on the customer number', async () => {
    await sendWaMedia(CONTACT, media, 'a', NOW, 'ecom')
    expect(h.direct).toHaveBeenLastCalledWith(expect.objectContaining({ audience: 'ecom' }))
    await sendWaMedia(OWNER, media, 'a', NOW, 'customer')
    expect(h.direct).toHaveBeenLastCalledWith(expect.objectContaining({ audience: 'customer' }))
  })

  it('platform sends a lead’s buttons as numbered text on the ecom number, never through the store sender', async () => {
    h.sender.mockResolvedValue({ provider: 'meta', config: { access_token: 't', phone_number_id: 'p' } })
    expect(await sendWaButtons(CONTACT, 'Happy?', ['Yes', 'No'], 'a', NOW, 'ecom')).toMatchObject({ ok: true, via: 'text' })
    expect(h.direct).toHaveBeenCalledWith(expect.objectContaining({ audience: 'ecom', text: numbered('Happy?', ['Yes', 'No']) }))
    expect(h.cloud).not.toHaveBeenCalled()
    expect(h.sender).not.toHaveBeenCalled()
  })

  it('store sends an owner’s buttons through the store’s Meta number', async () => {
    h.sender.mockResolvedValue({ provider: 'meta', config: { access_token: 't', phone_number_id: 'p' } })
    expect(await sendWaButtons(OWNER, 'Happy?', ['Yes'], 'a', NOW, 'customer')).toMatchObject({ ok: true, via: 'meta' })
    expect(h.cloud).toHaveBeenCalled()
  })

  it('keeps every gate whatever the sender', async () => {
    expect(await sendWaMedia({ ...CONTACT, consent_whatsapp_at: null }, media, 'a', NOW, 'ecom')).toEqual({ ok: false, error: 'no_consent' })
    expect(h.direct).not.toHaveBeenCalled()
  })
})
