import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({ getTenantSender: vi.fn(), updateSenderMeta: vi.fn(), notify: vi.fn(), queryMany: vi.fn() }))
vi.mock('@/lib/messaging/tenant-senders', () => ({ getTenantSender: m.getTenantSender, updateSenderMeta: m.updateSenderMeta, PLATFORM_TENANT_ID: 'flagship' }))
vi.mock('@/lib/shared/admin-notify', () => ({ createAdminNotification: m.notify }))
vi.mock('@/lib/shared/db', () => ({ queryMany: m.queryMany }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ billingTenantId: async () => 'store-1' }))

import { MetaGraphError } from '@/lib/messaging/meta-graph'
import { expiryFrom, isMetaAuthError, reportMetaAuthError, sweepTokenExpiry, tokenState } from '@/lib/messaging/meta-token'

const DAY = 86_400_000
const NOW = Date.parse('2026-12-01T00:00:00Z')
const at = (days: number) => new Date(NOW + days * DAY).toISOString()
const sender = (meta: Record<string, unknown>, provider = 'meta') => ({ provider, sender: '+919800000000', config: {}, meta })

beforeEach(() => {
  vi.resetAllMocks()
  m.queryMany.mockResolvedValue([{ id: 'owner-1' }, { id: 'owner-2' }])
  m.updateSenderMeta.mockResolvedValue(undefined)
  m.notify.mockResolvedValue(undefined)
})

describe('tokenState / expiryFrom', () => {
  it('reads the expiry: fine, within a week, lapsed, or flagged by Meta', () => {
    expect(tokenState({}, NOW)).toEqual({ expiresAt: null, needsReconnect: false, expiringSoon: false, reason: null })
    expect(tokenState({ token_expires_at: at(30) }, NOW)).toMatchObject({ needsReconnect: false, expiringSoon: false })
    expect(tokenState({ token_expires_at: at(6) }, NOW)).toMatchObject({ needsReconnect: false, expiringSoon: true })
    expect(tokenState({ token_expires_at: at(-1) }, NOW)).toMatchObject({ needsReconnect: true, expiringSoon: false, reason: 'The link expired' })
    expect(tokenState({ token_expires_at: at(30), needs_reconnect: true, reconnect_reason: 'Session invalidated' }, NOW)).toMatchObject({ needsReconnect: true, reason: 'Session invalidated' })
  })

  it('takes debug_token\'s expiry, 0 as never, and 60 days when Meta does not say', () => {
    expect(expiryFrom(1_800_000_000, NOW)).toBe(new Date(1_800_000_000_000).toISOString())
    expect(expiryFrom(0, NOW)).toBeNull()
    expect(expiryFrom(null, NOW)).toBe(at(60))
  })
})

describe('reportMetaAuthError', () => {
  it('only a Graph 190 counts', () => {
    expect(isMetaAuthError(new MetaGraphError('Error validating access token', 401, 190))).toBe(true)
    expect(isMetaAuthError(new MetaGraphError('Rate limit', 429, 4))).toBe(false)
    expect(isMetaAuthError(new Error('x'))).toBe(false)
  })

  it('marks the store\'s link for reconnecting once and tells each owner', async () => {
    m.getTenantSender.mockResolvedValue(sender({ phone_number_id: '8001' }))
    await reportMetaAuthError(new MetaGraphError('Error validating access token: Session has expired', 401, 190))
    expect(m.getTenantSender).toHaveBeenCalledWith('store-1', 'whatsapp', 'customer')
    expect(m.updateSenderMeta).toHaveBeenCalledWith('store-1', 'whatsapp', 'customer', expect.objectContaining({ needs_reconnect: true, reconnect_reason: 'Error validating access token: Session has expired' }))
    expect(m.notify).toHaveBeenCalledTimes(2)
    expect(m.notify).toHaveBeenCalledWith(expect.objectContaining({ type: 'wa_token_expired', title: 'Reconnect WhatsApp', link: '/admin/whatsapp', recipientAdminId: 'owner-1', severity: 'critical' }))
  })

  it('does nothing for other errors, an already flagged link, or a number that is not the store\'s own', async () => {
    await reportMetaAuthError(new MetaGraphError('Rate limit', 429, 4))
    m.getTenantSender.mockResolvedValue(sender({ needs_reconnect: true }))
    await reportMetaAuthError(new MetaGraphError('expired', 401, 190))
    m.getTenantSender.mockResolvedValue(sender({}, 'twilio'))
    await reportMetaAuthError(new MetaGraphError('expired', 401, 190))
    expect(m.updateSenderMeta).not.toHaveBeenCalled()
    expect(m.notify).not.toHaveBeenCalled()
  })

  it('never throws', async () => {
    m.getTenantSender.mockRejectedValue(new Error('control plane down'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await expect(reportMetaAuthError(new MetaGraphError('expired', 401, 190))).resolves.toBeUndefined()
  })
})

describe('sweepTokenExpiry', () => {
  it('warns the owners once a week ahead, then once when it lapses', async () => {
    m.getTenantSender.mockResolvedValue(sender({ token_expires_at: at(5) }))
    expect(await sweepTokenExpiry(NOW)).toBe('soon')
    expect(m.updateSenderMeta).toHaveBeenCalledWith('store-1', 'whatsapp', 'customer', { token_alert_soon: new Date(NOW).toISOString() })
    expect(m.notify).toHaveBeenCalledWith(expect.objectContaining({ type: 'wa_token_expiring', severity: 'warning' }))
    m.getTenantSender.mockResolvedValue(sender({ token_expires_at: at(5), token_alert_soon: 'x' }))
    expect(await sweepTokenExpiry(NOW)).toBe('none')
    m.getTenantSender.mockResolvedValue(sender({ token_expires_at: at(-1), token_alert_soon: 'x' }))
    expect(await sweepTokenExpiry(NOW)).toBe('expired')
    m.getTenantSender.mockResolvedValue(sender({ token_expires_at: at(-1), token_alert_soon: 'x', token_alert_expired: 'y' }))
    expect(await sweepTokenExpiry(NOW)).toBe('none')
  })

  it('nothing for a store without its own Meta number, or a token far from expiry', async () => {
    m.getTenantSender.mockResolvedValue(null)
    expect(await sweepTokenExpiry(NOW)).toBe('none')
    m.getTenantSender.mockResolvedValue(sender({ token_expires_at: at(40) }))
    expect(await sweepTokenExpiry(NOW)).toBe('none')
    expect(m.notify).not.toHaveBeenCalled()
  })
})
