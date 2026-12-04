import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({ query: vi.fn(), queryOne: vi.fn(), blockUsers: vi.fn(), getTenantSender: vi.fn(), billingTenantId: vi.fn(), reportMetaAuthError: vi.fn(), emitSession: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ query: m.query, queryOne: m.queryOne, queryMany: vi.fn() }))
vi.mock('@/lib/shared/messaging', () => ({ getWhatsAppProvider: vi.fn() }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ billingTenantId: m.billingTenantId }))
vi.mock('@/lib/messaging/tenant-senders', () => ({ PLATFORM_TENANT_ID: 'platform', getTenantSender: m.getTenantSender }))
vi.mock('@/lib/messaging/meta-graph', () => ({
  MetaGraphError: class MetaGraphError extends Error {
    constructor(message: string, readonly status: number) {
      super(message)
    }
  },
  blockUsers: m.blockUsers,
}))
vi.mock('@/lib/messaging/meta-token', () => ({ reportMetaAuthError: m.reportMetaAuthError }))
vi.mock('@/lib/support/sessions', () => ({ emitSession: m.emitSession }))

import { setContactBlocked } from '@/lib/whatsapp/block'
import { MetaGraphError } from '@/lib/messaging/meta-graph'
import { InboxError } from '@/lib/support/inbox/errors'

const session = (over: Record<string, unknown> = {}) => ({ id: 's1', channel: 'whatsapp', wa_provider: 'meta', contact_phone: '919810000000', user_id: null, ...over }) as any

beforeEach(() => {
  vi.resetAllMocks()
  m.billingTenantId.mockResolvedValue('t1')
  m.getTenantSender.mockResolvedValue({ provider: 'meta', sender: '+1', config: { access_token: 'tok', phone_number_id: 'pn1' } })
  m.blockUsers.mockResolvedValue(undefined)
  m.query.mockResolvedValue({ rowCount: 1 })
})

describe('setContactBlocked', () => {
  it('blocks on Meta with the store sender, records it and refreshes open pages', async () => {
    await setContactBlocked(session(), true, 'admin-1')
    expect(m.getTenantSender).toHaveBeenCalledWith('t1', 'whatsapp', 'customer')
    expect(m.blockUsers).toHaveBeenCalledWith('pn1', 'tok', ['+919810000000'], true)
    const [sql, params] = m.query.mock.calls[0]
    expect(sql).toContain('INSERT INTO wa_contacts')
    expect(params[0]).toBe('+919810000000')
    expect(params[1]).toEqual(expect.any(String))
    expect(params[2]).toBe('admin-1')
    expect(m.emitSession).toHaveBeenCalledWith('s1')
  })

  it('unblock clears blocked_at and blocked_by', async () => {
    await setContactBlocked(session(), false, 'admin-1')
    expect(m.blockUsers).toHaveBeenCalledWith('pn1', 'tok', ['+919810000000'], false)
    expect(m.query.mock.calls[0][1]).toEqual(['+919810000000', null, null])
  })

  it('a Meta failure is a 502 with Meta\'s message and nothing is stored', async () => {
    m.blockUsers.mockRejectedValue(new MetaGraphError('Not allowed', 400))
    await expect(setContactBlocked(session(), true, 'a')).rejects.toMatchObject({ status: 502, message: 'Not allowed' })
    expect(m.reportMetaAuthError).toHaveBeenCalled()
    expect(m.query).not.toHaveBeenCalled()
    expect(m.emitSession).not.toHaveBeenCalled()
  })

  it('refuses non-meta chats, chats without a number and stores without a Meta number', async () => {
    await expect(setContactBlocked(session({ wa_provider: 'twilio' }), true, 'a')).rejects.toBeInstanceOf(InboxError)
    await expect(setContactBlocked(session({ contact_phone: null }), true, 'a')).rejects.toMatchObject({ status: 400 })
    m.getTenantSender.mockResolvedValue(null)
    await expect(setContactBlocked(session(), true, 'a')).rejects.toMatchObject({ status: 409 })
    expect(m.blockUsers).not.toHaveBeenCalled()
  })
})
