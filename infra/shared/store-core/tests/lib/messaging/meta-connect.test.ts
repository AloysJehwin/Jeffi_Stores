import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const g = vi.hoisted(() => ({
  exchangeSignupCode: vi.fn(), debugToken: vi.fn(), subscribeApp: vi.fn(), unsubscribeApp: vi.fn(), getPhoneNumber: vi.fn(),
  registerNumber: vi.fn(), startAppSync: vi.fn(), getBusinessProfile: vi.fn(), listPhoneNumbers: vi.fn(),
}))
vi.mock('@/lib/messaging/meta-graph', async () => {
  class MetaGraphError extends Error {
    constructor(message: string, readonly status: number, readonly code?: number, readonly subcode?: number, readonly traceId?: string) { super(message) }
  }
  return {
    MetaGraphError,
    REDIRECT_MISMATCH: 36008,
    metaWhatsAppEnv: () => ({ appId: 'app', appSecret: 's', configId: 'cfg', verifyToken: 'v', graphVersion: 'v27.0', configured: true, missing: [] }),
    ...g,
  }
})
const s = vi.hoisted(() => ({ saveTenantSender: vi.fn(), updateSenderMeta: vi.fn(), listTenantSenders: vi.fn(), getTenantSender: vi.fn(), deleteTenantSender: vi.fn() }))
vi.mock('@/lib/messaging/tenant-senders', () => s)
vi.mock('@/lib/shared/db', () => ({ query: vi.fn().mockResolvedValue({ rows: [] }), queryMany: vi.fn().mockResolvedValue([]) }))
vi.mock('@/lib/messaging/library', () => ({ messagingTenant: async () => ({ tenantId: 'ten', slug: 'shop' }), serviceToken: () => 'tok' }))

import { connectWhatsApp, disconnectWhatsApp, redirectCandidates, refreshProfile, whatsappConnection } from '@/lib/messaging/meta-connect'
import { MetaGraphError } from '@/lib/messaging/meta-graph'
import { query } from '@/lib/shared/db'

const T = '11111111-1111-1111-1111-111111111111'
const owner = { role: 'super_admin', scopes: ['whatsapp:write', 'credentials:write'] }
const base = { tenantId: T, code: 'AQBcode123', wabaId: '9001', phoneNumberId: '8001', mode: 'coexistence' as const, adminId: 'adm-1', viewer: owner }

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ templates: [{}, {}] }) }))
  g.exchangeSignupCode.mockResolvedValue('biz-token')
  g.debugToken.mockResolvedValue({ wabaIds: ['9001'], expiresAt: 1_800_000_000 })
  g.subscribeApp.mockResolvedValue(undefined)
  g.unsubscribeApp.mockResolvedValue(undefined)
  g.registerNumber.mockResolvedValue(undefined)
  g.getPhoneNumber.mockResolvedValue({ id: '8001', display_phone_number: '+91 98000 00000', verified_name: 'Halo Audio', quality_rating: 'GREEN', status: 'CONNECTED' })
  g.startAppSync.mockResolvedValue('req')
  g.getBusinessProfile.mockResolvedValue({ about: 'Hardware, since 1990', profile_picture_url: 'https://pps.whatsapp.net/p.jpg' })
  s.listTenantSenders.mockResolvedValue([])
  s.getTenantSender.mockResolvedValue(null)
  s.saveTenantSender.mockResolvedValue({})
  s.updateSenderMeta.mockResolvedValue(undefined)
})
afterEach(() => vi.unstubAllGlobals())

describe('connectWhatsApp', () => {
  it('saves a meta sender with the full ids in meta, requests the sync and resyncs templates', async () => {
    await connectWhatsApp(base)
    expect(g.subscribeApp).toHaveBeenCalledWith('9001', 'biz-token')
    expect(g.registerNumber).not.toHaveBeenCalled()
    expect(s.saveTenantSender).toHaveBeenCalledWith(expect.objectContaining({
      tenantId: T, channel: 'whatsapp', audience: 'inbox', provider: 'meta', sender: '+919800000000', createdBy: 'adm-1',
      config: { access_token: 'biz-token', phone_number_id: '8001', waba_id: '9001', mode: 'coexistence' },
      extraMeta: expect.objectContaining({ phone_number_id: '8001', waba_id: '9001', verified_name: 'Halo Audio', quality: 'GREEN', mode: 'coexistence', about: 'Hardware, since 1990', profile_picture_url: 'https://pps.whatsapp.net/p.jpg', token_expires_at: new Date(1_800_000_000_000).toISOString() }),
    }))
    // The shop's public WhatsApp number stays what Site controls says: linking is for the WhatsApp page alone.
    expect(vi.mocked(query).mock.calls.some(c => String(c[0]).includes('site_settings'))).toBe(false)
    expect(g.startAppSync).toHaveBeenCalledWith('8001', 'biz-token', 'smb_app_state_sync')
    expect(g.startAppSync).toHaveBeenCalledWith('8001', 'biz-token', 'history')
    expect(s.updateSenderMeta).toHaveBeenCalledWith(T, 'whatsapp', 'inbox', { sync_contacts: 'requested', sync_history: 'requested' })
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/wa/meta/templates/sync'), expect.objectContaining({ method: 'POST' }))
  })

  it('cloud mode registers the number with the PIN, and needs one', async () => {
    await expect(connectWhatsApp({ ...base, mode: 'cloud' })).rejects.toThrow(/6-digit PIN/)
    expect(g.exchangeSignupCode).not.toHaveBeenCalled()
    await connectWhatsApp({ ...base, mode: 'cloud', pin: '123456' })
    expect(g.registerNumber).toHaveBeenCalledWith('8001', 'biz-token', '123456')
    expect(g.startAppSync).not.toHaveBeenCalled()
  })

  it('connecting the linked number again renews the token in place: no PIN, register, sync or template resubmit', async () => {
    s.getTenantSender.mockResolvedValue({ provider: 'meta', config: { access_token: 'old' }, meta: { phone_number_id: '8001', connected_at: '2026-10-01T00:00:00Z', connected_by: 'adm-0', sync_history: 'requested', needs_reconnect: true } })
    g.debugToken.mockResolvedValue({ wabaIds: ['9001'], expiresAt: null })
    const before = Date.now()
    await connectWhatsApp({ ...base, mode: 'cloud' })
    expect(g.registerNumber).not.toHaveBeenCalled()
    expect(g.startAppSync).not.toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()
    const meta = s.saveTenantSender.mock.calls[0][0].extraMeta
    expect(s.saveTenantSender.mock.calls[0][0].config.access_token).toBe('biz-token')
    expect(meta).toMatchObject({ connected_at: '2026-10-01T00:00:00Z', connected_by: 'adm-0', sync_history: 'requested' })
    expect(meta.needs_reconnect).toBeUndefined()
    // Meta didn't say: 60 days from now.
    expect(Date.parse(meta.token_expires_at) - before).toBeGreaterThanOrEqual(60 * 86_400_000 - 1000)
  })

  it('refuses a WABA the token was not granted', async () => {
    g.debugToken.mockResolvedValue({ wabaIds: ['7777'], expiresAt: 0 })
    await expect(connectWhatsApp(base)).rejects.toThrow('This WhatsApp account was not shared during sign-up')
    expect(g.subscribeApp).not.toHaveBeenCalled()
    expect(s.saveTenantSender).not.toHaveBeenCalled()
  })

  // "Continue with your previous settings" in Meta's window returns a code without the FINISH ids.
  it('without the ids, links the one WABA the code was granted and its one number', async () => {
    g.listPhoneNumbers.mockResolvedValue([{ id: '8001', display_phone_number: '+91 98000 00000' }])
    await connectWhatsApp({ ...base, wabaId: undefined, phoneNumberId: undefined })
    expect(g.listPhoneNumbers).toHaveBeenCalledWith('9001', 'biz-token')
    expect(g.subscribeApp).toHaveBeenCalledWith('9001', 'biz-token')
    expect(s.saveTenantSender).toHaveBeenCalledWith(expect.objectContaining({ config: expect.objectContaining({ phone_number_id: '8001', waba_id: '9001' }) }))
  })

  it('with only the account id from Meta, links that account\'s one number', async () => {
    g.listPhoneNumbers.mockResolvedValue([{ id: '8001', display_phone_number: '+91 98000 00000' }])
    await connectWhatsApp({ ...base, phoneNumberId: undefined })
    expect(g.listPhoneNumbers).toHaveBeenCalledWith('9001', 'biz-token')
    expect(s.saveTenantSender).toHaveBeenCalledWith(expect.objectContaining({ config: expect.objectContaining({ phone_number_id: '8001', waba_id: '9001' }) }))
  })

  it('without the ids, asks the owner to pick in Meta when the code covers several numbers or accounts', async () => {
    g.listPhoneNumbers.mockResolvedValue([{ id: '8001', display_phone_number: '1' }, { id: '8002', display_phone_number: '2' }])
    await expect(connectWhatsApp({ ...base, wabaId: undefined, phoneNumberId: undefined })).rejects.toThrow(/Edit settings/)
    g.debugToken.mockResolvedValueOnce({ wabaIds: ['9001', '9002'], expiresAt: null })
    await expect(connectWhatsApp({ ...base, wabaId: undefined, phoneNumberId: undefined })).rejects.toThrow(/Edit settings/)
    g.debugToken.mockResolvedValueOnce({ wabaIds: [], expiresAt: null })
    await expect(connectWhatsApp({ ...base, wabaId: undefined, phoneNumberId: undefined })).rejects.toThrow(/No WhatsApp account was shared/)
    expect(s.saveTenantSender).not.toHaveBeenCalled()
  })

  it("passes the popup's redirect_uri, the page and the root as exchange candidates", async () => {
    const xd = 'https://staticxx.facebook.com/x/connect/xd_arbiter/?version=46#cb=f1'
    await connectWhatsApp({ ...base, dialogRedirects: [xd, 'https://shop.in/admin/whatsapp'], pageUrl: 'https://shop.in/admin/whatsapp?x=1' })
    expect(g.exchangeSignupCode).toHaveBeenCalledWith('AQBcode123', [
      xd, 'https://shop.in/admin/whatsapp', 'https://staticxx.facebook.com/x/connect/xd_arbiter/?version=46', '', 'https://shop.in/',
    ])
    expect(redirectCandidates({ pageUrl: 'not a url' })).toEqual([''])
  })

  it("shows Meta's own reason and reference when the sign-in is refused", async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    g.exchangeSignupCode.mockRejectedValueOnce(new MetaGraphError('Error validating verification code.', 400, 100, 36008, 'AbC'))
    await expect(connectWhatsApp(base)).rejects.toThrow('Meta did not accept the sign-in: Error validating verification code. (Meta ref AbC). Start the connection again.')
    g.exchangeSignupCode.mockRejectedValueOnce(new MetaGraphError('This authorization code has been used.', 400, 100, 36009))
    await expect(connectWhatsApp(base)).rejects.toThrow('That sign-in was already used. Start the connection again.')
  })

  it('a failed sync request or template sync does not undo the connection', async () => {
    g.startAppSync.mockRejectedValue(new Error('already requested'))
    vi.mocked(fetch).mockRejectedValue(new Error('messaging down'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await expect(connectWhatsApp(base)).resolves.toBeTruthy()
    expect(s.updateSenderMeta).toHaveBeenCalledWith(T, 'whatsapp', 'inbox', { sync_contacts: 'failed: already requested', sync_history: 'failed: already requested' })
  })
})

describe('refreshProfile', () => {
  it('re-reads name, quality, photo and about into the sender meta', async () => {
    s.getTenantSender.mockResolvedValue({ provider: 'meta', config: { access_token: 't', phone_number_id: '8001' } })
    g.getPhoneNumber.mockResolvedValue({ id: '8001', display_phone_number: '+91 98000 00000', verified_name: 'Halo Audio Co', quality_rating: 'YELLOW', status: 'CONNECTED' })
    await refreshProfile(T)
    expect(g.getPhoneNumber).toHaveBeenCalledWith('8001', 't')
    expect(s.updateSenderMeta).toHaveBeenCalledWith(T, 'whatsapp', 'inbox', {
      verified_name: 'Halo Audio Co', quality: 'YELLOW', status: 'CONNECTED', about: 'Hardware, since 1990', profile_picture_url: 'https://pps.whatsapp.net/p.jpg',
    })
  })

  it('keeps going when the profile read fails, and refuses without a meta number', async () => {
    s.getTenantSender.mockResolvedValue({ provider: 'meta', config: { access_token: 't', phone_number_id: '8001' } })
    g.getBusinessProfile.mockRejectedValue(new Error('nope'))
    await refreshProfile(T)
    expect(s.updateSenderMeta).toHaveBeenCalledWith(T, 'whatsapp', 'inbox', expect.objectContaining({ verified_name: 'Halo Audio', about: null, profile_picture_url: null }))
    s.getTenantSender.mockResolvedValue({ provider: 'twilio', config: {} })
    await expect(refreshProfile(T)).rejects.toThrow(/No WhatsApp number/)
  })
})

describe('whatsappConnection / disconnectWhatsApp', () => {
  it('reports a connected number and the viewer\'s rights', async () => {
    s.listTenantSenders.mockResolvedValue([{ channel: 'whatsapp', audience: 'inbox', provider: 'meta', sender: '+919800000000', status: 'active', createdAt: '2026-12-01T00:00:00Z', meta: { phone_number_id: '8001', waba_id: '9001', mode: 'cloud', verified_name: 'Halo', profile_picture_url: 'https://pps.whatsapp.net/p.jpg', about: 'Hi' } }])
    const c = await whatsappConnection(T, owner)
    expect(c).toMatchObject({ configured: true, canManage: true, connected: { number: '+919800000000', phoneNumberId: '8001', wabaId: '9001', mode: 'cloud', verifiedName: 'Halo', profilePictureUrl: 'https://pps.whatsapp.net/p.jpg', about: 'Hi', token: { expiresAt: null, needsReconnect: false, expiringSoon: false } }, otherProvider: null })
    // A Manager cannot manage the link even holding both scopes.
    expect((await whatsappConnection(T, { role: 'admin', scopes: ['whatsapp:write', 'credentials:write'] })).canManage).toBe(false)
    expect((await whatsappConnection(T, { role: 'super_admin', scopes: ['whatsapp:write'] })).canManage).toBe(false)
  })

  it('names the number the store\'s own messages keep going out from', async () => {
    s.listTenantSenders.mockResolvedValue([{ channel: 'whatsapp', audience: 'customer', provider: 'twilio', sender: '+18722179910', status: 'active', createdAt: '2026-01-01T00:00:00Z', meta: {} }])
    const c = await whatsappConnection(T, owner)
    expect(c.connected).toBeNull()
    expect(c.otherProvider).toEqual({ provider: 'twilio', number: '+18722179910' })
  })

  it('disconnect removes only a meta row', async () => {
    s.getTenantSender.mockResolvedValue({ provider: 'twilio', config: {} })
    await expect(disconnectWhatsApp(T)).rejects.toThrow(/No WhatsApp number/)
    s.getTenantSender.mockResolvedValue({ provider: 'meta', config: { access_token: 't', waba_id: '9001' } })
    await disconnectWhatsApp(T)
    expect(g.unsubscribeApp).toHaveBeenCalledWith('9001', 't')
    expect(s.deleteTenantSender).toHaveBeenCalledWith(T, 'whatsapp', 'inbox')
  })
})
