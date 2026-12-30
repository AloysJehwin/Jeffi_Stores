import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({ updateWaChat: vi.fn(), getSessionRow: vi.fn() }))
vi.mock('@/lib/whatsapp/chats', () => ({ updateWaChat: m.updateWaChat }))
vi.mock('@/lib/support/sessions', () => ({ getSessionRow: m.getSessionRow }))
vi.mock('@/lib/support/http', () => ({ agentRef: vi.fn() }))
vi.mock('@/lib/support/inbox/assign', () => ({ listAgents: vi.fn(), assignChat: vi.fn() }))
vi.mock('@/lib/support/inbox/catalog', () => ({ searchCatalog: vi.fn() }))
vi.mock('@/lib/support/inbox/context', () => ({ buildOpsContext: vi.fn() }))
vi.mock('@/lib/support/inbox/customer', () => ({ linkOrCreateCustomer: vi.fn() }))
vi.mock('@/lib/support/inbox/notes', () => ({ addNote: vi.fn(), listNotes: vi.fn() }))

import { reopenOrRefuse } from '@/lib/support/inbox/api/ops'

const ctx = (session: Record<string, unknown>): any => ({ admin: { adminId: 'a1' }, session })

beforeEach(() => {
  Object.values(m).forEach(f => f.mockReset())
})

describe('reopenOrRefuse', () => {
  it('lets an open chat through untouched', async () => {
    expect(await reopenOrRefuse(ctx({ id: 's1', status: 'open' }))).toBeNull()
    expect(m.updateWaChat).not.toHaveBeenCalled()
  })

  it('reopens a closed meta WhatsApp chat and refreshes the session', async () => {
    m.getSessionRow.mockResolvedValue({ id: 's1', status: 'open' })
    const c = ctx({ id: 's1', status: 'closed', channel: 'whatsapp', wa_provider: 'meta' })
    expect(await reopenOrRefuse(c)).toBeNull()
    expect(m.updateWaChat).toHaveBeenCalledWith('s1', { status: 'open' })
    expect(c.session.status).toBe('open')
  })

  it('refuses a closed web or app chat with 409', async () => {
    const res = await reopenOrRefuse(ctx({ id: 's1', status: 'closed', channel: 'web', wa_provider: null }))
    expect(res?.status).toBe(409)
    expect(await res?.json()).toEqual({ error: 'This chat is closed' })
    expect(m.updateWaChat).not.toHaveBeenCalled()
  })
})
