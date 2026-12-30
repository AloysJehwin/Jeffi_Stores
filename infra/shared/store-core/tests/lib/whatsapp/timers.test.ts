import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const m = vi.hoisted(() => ({ query: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn(), emitSession: vi.fn(), updateSession: vi.fn(), settings: vi.fn(), withinHours: vi.fn(), sweepReminders: vi.fn(), sendDue: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ query: m.query, queryOne: m.queryOne, queryMany: m.queryMany }))
vi.mock('@/lib/support/sessions', () => ({ emitSession: m.emitSession, updateSession: m.updateSession }))
vi.mock('@/lib/support/inbox-settings', () => ({ getInboxSettings: m.settings, withinHours: m.withinHours }))
vi.mock('@/lib/whatsapp/reminders', () => ({ sweepReminders: m.sweepReminders }))
vi.mock('@/lib/support/wa-ai/auto-reply', () => ({ sendDueAutoReply: m.sendDue }))

import { onWaMessagePosted, setAiTimer, sweepWaTimers, TimerError } from '@/lib/whatsapp/timers'

const NOW = new Date('2026-12-01T10:00:00Z')
const store = (over: Record<string, unknown> = {}) => ({ aiEnabled: true, autoReply: false, autoReplyAfterMinutes: 30, hours: null, ...over })
const chat = (over: Record<string, unknown> = {}) => ({ ai_enabled: true, ai_timer_minutes: null, ai_timer_until: null, ...over })
const due = () => m.updateSession.mock.calls.find(c => 'ai_reply_due_at' in c[1])?.[1].ai_reply_due_at

beforeEach(() => {
  vi.resetAllMocks()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  m.settings.mockResolvedValue(store())
  m.withinHours.mockReturnValue(true)
  m.sweepReminders.mockResolvedValue(0)
})
afterEach(() => vi.useRealTimers())

describe('scheduling on a new message', () => {
  it('a customer message arms the chat timer: now + its minutes', async () => {
    m.queryOne.mockResolvedValue(chat({ ai_timer_minutes: 10 }))
    await onWaMessagePosted({ id: 's1' }, 'customer')
    expect(m.updateSession).toHaveBeenCalledWith('s1', { ai_reply_due_at: new Date(NOW.getTime() + 10 * 60_000).toISOString() })
  })

  it('a timer that ended is ignored, then the store default applies inside business hours', async () => {
    m.queryOne.mockResolvedValue(chat({ ai_timer_minutes: 10, ai_timer_until: '2026-12-01T09:00:00Z' }))
    m.settings.mockResolvedValue(store({ autoReply: true, autoReplyAfterMinutes: 45 }))
    await onWaMessagePosted({ id: 's1' }, 'customer')
    expect(due()).toBe(new Date(NOW.getTime() + 45 * 60_000).toISOString())
  })

  it('a timer with a future end still counts', async () => {
    m.queryOne.mockResolvedValue(chat({ ai_timer_minutes: 5, ai_timer_until: '2026-12-01T12:00:00Z' }))
    await onWaMessagePosted({ id: 's1' }, 'customer')
    expect(due()).toBe(new Date(NOW.getTime() + 5 * 60_000).toISOString())
  })

  it('the store default does not run outside business hours or when off', async () => {
    m.queryOne.mockResolvedValue(chat())
    m.settings.mockResolvedValue(store({ autoReply: true }))
    m.withinHours.mockReturnValue(false)
    await onWaMessagePosted({ id: 's1' }, 'customer')
    m.withinHours.mockReturnValue(true)
    m.settings.mockResolvedValue(store({ autoReply: false }))
    await onWaMessagePosted({ id: 's1' }, 'customer')
    expect(m.updateSession).not.toHaveBeenCalled()
  })

  it('nothing is armed when the AI is off for the store or the chat', async () => {
    m.queryOne.mockResolvedValue(chat({ ai_timer_minutes: 10 }))
    m.settings.mockResolvedValue(store({ aiEnabled: false }))
    await onWaMessagePosted({ id: 's1' }, 'customer')
    m.settings.mockResolvedValue(store())
    m.queryOne.mockResolvedValue(chat({ ai_enabled: false, ai_timer_minutes: 10 }))
    await onWaMessagePosted({ id: 's1' }, 'customer')
    expect(m.updateSession).not.toHaveBeenCalled()
  })

  it('a staff message (also a phone echo) or an AI message cancels the pending answer and tells the inbox', async () => {
    m.queryOne.mockResolvedValue({ id: 's1' })
    await onWaMessagePosted({ id: 's1' }, 'admin')
    await onWaMessagePosted({ id: 's1' }, 'ai')
    expect(m.queryOne.mock.calls).toHaveLength(2)
    expect(m.queryOne.mock.calls[0][0]).toContain('ai_reply_due_at = NULL')
    expect(m.emitSession).toHaveBeenCalledTimes(2)
  })

  it('does not emit when nothing was pending, and a system message does nothing', async () => {
    m.queryOne.mockResolvedValue(null)
    await onWaMessagePosted({ id: 's1' }, 'admin')
    await onWaMessagePosted({ id: 's1' }, 'system')
    expect(m.emitSession).not.toHaveBeenCalled()
    expect(m.queryOne).toHaveBeenCalledTimes(1)
  })
})

describe('setAiTimer', () => {
  it('null cancels the timer, its end and the pending answer', async () => {
    m.updateSession.mockResolvedValue({ id: 's1' })
    await setAiTimer('s1', { minutes: null })
    expect(m.updateSession).toHaveBeenCalledWith('s1', { ai_timer_minutes: null, ai_timer_until: null, ai_reply_due_at: null })
  })

  it('times an unanswered customer message from when it arrived (never in the past)', async () => {
    m.queryOne.mockResolvedValue({ sender: 'customer', at: '2026-12-01T09:55:00Z' })
    await setAiTimer('s1', { minutes: 30, until: '2026-12-01T20:00:00Z' })
    expect(m.updateSession).toHaveBeenCalledWith('s1', { ai_timer_minutes: 30, ai_timer_until: '2026-12-01T20:00:00.000Z', ai_reply_due_at: new Date('2026-12-01T10:25:00Z').toISOString() })
    m.updateSession.mockClear()
    m.queryOne.mockResolvedValue({ sender: 'customer', at: '2026-12-01T08:00:00Z' })
    await setAiTimer('s1', { minutes: 10 })
    expect(due()).toBe(NOW.toISOString())
  })

  it('no pending answer when the last word was the store\'s, or the timer ends first', async () => {
    m.queryOne.mockResolvedValue({ sender: 'admin', at: '2026-12-01T09:55:00Z' })
    await setAiTimer('s1', { minutes: 10 })
    expect(due()).toBeNull()
    m.updateSession.mockClear()
    m.queryOne.mockResolvedValue({ sender: 'customer', at: '2026-12-01T09:59:00Z' })
    await setAiTimer('s1', { minutes: 60, until: '2026-12-01T10:30:00Z' })
    expect(due()).toBeNull()
  })

  it('rejects minutes out of range and end times that are invalid or past', async () => {
    await expect(setAiTimer('s1', { minutes: 0 })).rejects.toBeInstanceOf(TimerError)
    await expect(setAiTimer('s1', { minutes: 1441 })).rejects.toBeInstanceOf(TimerError)
    await expect(setAiTimer('s1', { minutes: 10, until: 'soon' })).rejects.toThrow('not valid')
    await expect(setAiTimer('s1', { minutes: 10, until: '2026-12-01T09:00:00Z' })).rejects.toThrow('future')
    expect(m.updateSession).not.toHaveBeenCalled()
  })
})

describe('sweepWaTimers', () => {
  it('sends the answers that came due, expires ended timers and counts reminders', async () => {
    m.queryMany.mockResolvedValueOnce([{ id: 'old' }]).mockResolvedValueOnce([{ id: 'a' }, { id: 'b' }, { id: 'c' }])
    m.sendDue.mockResolvedValueOnce({ sent: true }).mockResolvedValueOnce({ sent: false, reason: 'x' }).mockRejectedValueOnce(new Error('boom'))
    m.sweepReminders.mockResolvedValue(2)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await sweepWaTimers()).toEqual({ replies: 1, reminders: 2 })
    expect(m.emitSession).toHaveBeenCalledWith('old')
    expect(m.sendDue.mock.calls.map(c => c[0])).toEqual(['a', 'b', 'c'])
    expect(m.queryMany.mock.calls[1][0]).toContain(`wa_provider = 'meta'`)
  })

  it('does nothing when nothing is due', async () => {
    m.queryMany.mockResolvedValue([])
    expect(await sweepWaTimers()).toEqual({ replies: 0, reminders: 0 })
    expect(m.sendDue).not.toHaveBeenCalled()
  })
})
