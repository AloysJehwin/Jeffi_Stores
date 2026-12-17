import { describe, it, expect } from 'vitest'
import { dueReminder, inSendWindow, stoppedAt, type ReminderCandidate } from '@controller/lib/onboarding-reminders/select'

const H = 3_600_000
const now = new Date('2026-12-17T08:00:00Z')
const ago = (hours: number) => new Date(now.getTime() - hours * H)
const draft = (over: Partial<ReminderCandidate> = {}): ReminderCandidate => ({
  status: 'draft', currentStep: 6, stepKey: 'bank', draftCreatedAt: ago(100), draftUpdatedAt: ago(30), sent: [], ...over,
})

describe('which onboarding reminder is due', () => {
  it('follows the 24 h / 72 h rules, the cap and the stop rules', () => {
    expect(dueReminder(draft({ draftUpdatedAt: ago(23) }), now)).toBeNull()
    expect(dueReminder(draft({ draftUpdatedAt: ago(25) }), now)).toBe(1)
    expect(dueReminder(draft({ status: 'submitted' }), now)).toBeNull()
    expect(dueReminder(draft({ draftCreatedAt: ago(31 * 24) }), now)).toBeNull()

    const first = { number: 1, draftUpdatedAt: ago(80), sentAt: ago(56) }
    // Nothing changed since reminder 1: reminder 2 waits for 72 h of inactivity.
    expect(dueReminder(draft({ draftUpdatedAt: ago(80), sent: [first] }), now)).toBe(2)
    expect(dueReminder(draft({ draftUpdatedAt: ago(60), sent: [{ ...first, draftUpdatedAt: ago(60), sentAt: ago(30) }] }), now)).toBeNull()
    // Back on the draft since reminder 1: the clock restarts at 24 h, still capped at two in all.
    expect(dueReminder(draft({ draftUpdatedAt: ago(26), sent: [first] }), now)).toBe(2)
    expect(dueReminder(draft({ draftUpdatedAt: ago(10), sent: [first] }), now)).toBeNull()
    expect(dueReminder(draft({ sent: [first, { number: 2, draftUpdatedAt: ago(80), sentAt: ago(30) }] }), now)).toBeNull()
    // Never two within a day.
    expect(dueReminder(draft({ draftUpdatedAt: ago(100), sent: [{ ...first, draftUpdatedAt: ago(26), sentAt: ago(12) }] }), now)).toBeNull()
  })

  it('sends only 9:00 to 20:00 IST and names the step they stopped at', () => {
    expect(inSendWindow(new Date('2026-12-17T03:29:00Z'))).toBe(false)
    expect(inSendWindow(new Date('2026-12-17T03:30:00Z'))).toBe(true)
    expect(inSendWindow(new Date('2026-12-17T14:29:00Z'))).toBe(true)
    expect(inSendWindow(new Date('2026-12-17T14:30:00Z'))).toBe(false)
    expect(stoppedAt({ currentStep: 6, stepKey: 'bank' })).toEqual({ key: 'bank', left: 3 })
    expect(stoppedAt({ currentStep: 7, stepKey: null })).toEqual({ key: 'site', left: 7 })
  })
})
