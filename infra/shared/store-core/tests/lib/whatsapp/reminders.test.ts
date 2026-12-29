import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const m = vi.hoisted(() => ({ queryOne: vi.fn(), queryMany: vi.fn(), updateSession: vi.fn(), getSessionRow: vi.fn(), emitSession: vi.fn(), notify: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ queryOne: m.queryOne, queryMany: m.queryMany }))
vi.mock('@/lib/shared/admin-notify', () => ({ createAdminNotification: m.notify }))
vi.mock('@/lib/support/sessions', () => ({ updateSession: m.updateSession, getSessionRow: m.getSessionRow, emitSession: m.emitSession }))

import { setReminder, sweepReminders, ReminderError } from '@/lib/whatsapp/reminders'

const NOW = new Date('2026-12-01T10:00:00Z')
beforeEach(() => {
  vi.resetAllMocks()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
})
afterEach(() => vi.useRealTimers())

describe('setReminder', () => {
  it('stores it for the assigned admin by default, else the one setting it, and resets reminded_at', async () => {
    m.getSessionRow.mockResolvedValue({ id: 's1', assigned_admin_id: 'asha' })
    await setReminder('s1', { at: '2026-12-01T11:00:00Z', note: ' call back ' }, { adminId: 'me' })
    expect(m.updateSession).toHaveBeenCalledWith('s1', { remind_at: '2026-12-01T11:00:00.000Z', remind_note: 'call back', remind_admin_id: 'asha', reminded_at: null })
    m.getSessionRow.mockResolvedValue({ id: 's1', assigned_admin_id: null })
    await setReminder('s1', { at: '2026-12-01T11:00:00Z' }, { adminId: 'me' })
    expect(m.updateSession.mock.calls[1][1]).toMatchObject({ remind_admin_id: 'me', remind_note: null })
    await setReminder('s1', { at: '2026-12-01T11:00:00Z', adminId: 'bala' }, { adminId: 'me' })
    expect(m.updateSession.mock.calls[2][1].remind_admin_id).toBe('bala')
  })

  it('null clears everything', async () => {
    await setReminder('s1', { at: null }, { adminId: 'me' })
    expect(m.updateSession).toHaveBeenCalledWith('s1', { remind_at: null, remind_note: null, remind_admin_id: null, reminded_at: null })
  })

  it('must be a valid time in the future', async () => {
    await expect(setReminder('s1', { at: 'tomorrow-ish' }, { adminId: 'me' })).rejects.toBeInstanceOf(ReminderError)
    await expect(setReminder('s1', { at: '2026-12-01T09:00:00Z' }, { adminId: 'me' })).rejects.toThrow('future')
    expect(m.updateSession).not.toHaveBeenCalled()
  })

  it('returns null for a chat that is not there', async () => {
    m.getSessionRow.mockResolvedValue(null)
    expect(await setReminder('nope', { at: '2026-12-01T11:00:00Z' }, { adminId: 'me' })).toBeNull()
  })
})

describe('sweepReminders', () => {
  it('claims a due reminder, notifies the chosen admin (assigned as fallback) and links to the chat', async () => {
    m.queryMany.mockResolvedValue([
      { id: 's1', remind_note: 'send the quote', remind_admin_id: 'asha', assigned_admin_id: 'bala' },
      { id: 's2', remind_note: null, remind_admin_id: null, assigned_admin_id: 'bala' },
    ])
    m.queryOne.mockImplementation(async (sql: string) => (sql.includes('reminded_at = now()') ? { id: 'x' } : { name: 'Priya' }))
    expect(await sweepReminders()).toBe(2)
    expect(m.notify).toHaveBeenNthCalledWith(1, expect.objectContaining({
      type: 'whatsapp_reminder', category: 'support', title: 'Reminder: Priya', message: 'send the quote', link: '/admin/whatsapp?c=s1',
      entityType: 'support_session', entityId: 's1', recipientAdminId: 'asha',
    }))
    expect(m.notify.mock.calls[1][0].recipientAdminId).toBe('bala')
    expect(m.emitSession).toHaveBeenCalledTimes(2)
  })

  it('skips one another sweep already claimed', async () => {
    m.queryMany.mockResolvedValue([{ id: 's1', remind_note: null, remind_admin_id: null, assigned_admin_id: null }])
    m.queryOne.mockResolvedValue(null)
    expect(await sweepReminders()).toBe(0)
    expect(m.notify).not.toHaveBeenCalled()
  })
})
