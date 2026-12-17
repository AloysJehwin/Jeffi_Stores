import { WIZARD_STEPS, resumeStep } from '@controller/app/(ecom)/ecom/onboard/steps'

// Who is owed an onboarding reminder, as a pure function of rows and the clock. The job (run.ts) feeds it rows.

export const HOUR = 3_600_000
/** First reminder after this long without onboarding activity. */
export const FIRST_AFTER_HOURS = 24
/** Second reminder, when nothing changed since the first. */
export const SECOND_AFTER_HOURS = 72
/** Never more than one reminder in this many hours to one owner. */
export const MIN_GAP_HOURS = 24
/** A draft older than this gets none. */
export const MAX_DRAFT_AGE_DAYS = 30
/** Reminders an owner can ever get. */
export const MAX_REMINDERS = 2

export interface SentReminder {
  number: number
  draftUpdatedAt: Date
  sentAt: Date
}

export interface ReminderCandidate {
  status: string
  currentStep: number | null
  stepKey: string | null
  draftCreatedAt: Date
  /** Last onboarding activity. */
  draftUpdatedAt: Date
  sent: SentReminder[]
}

/** Which reminder (1 or 2) is due now, or null. */
export function dueReminder(c: ReminderCandidate, now: Date): 1 | 2 | null {
  if (c.status !== 'draft') return null
  if (now.getTime() - c.draftCreatedAt.getTime() > MAX_DRAFT_AGE_DAYS * 24 * HOUR) return null
  if (c.sent.length >= MAX_REMINDERS) return null
  const last = c.sent.reduce<SentReminder | null>((a, s) => (!a || s.sentAt > a.sentAt ? s : a), null)
  if (last && now.getTime() - last.sentAt.getTime() < MIN_GAP_HOURS * HOUR) return null
  // After a return visit (updated_at moved since the last reminder) the clock starts over; the cap does not.
  const unchanged = !!last && last.draftUpdatedAt.getTime() === c.draftUpdatedAt.getTime()
  const wait = unchanged ? SECOND_AFTER_HOURS : FIRST_AFTER_HOURS
  if (now.getTime() - c.draftUpdatedAt.getTime() < wait * HOUR) return null
  return c.sent.length === 0 ? 1 : 2
}

/** 9:00 up to 20:00 India time; outside it the job waits for its next run. */
export function inSendWindow(now: Date): boolean {
  const hour = new Date(now.getTime() + 330 * 60_000).getUTCHours()
  return hour >= 9 && hour < 20
}

/** The wizard step the draft stopped at: its key and how many steps are left, that one included. */
export function stoppedAt(c: Pick<ReminderCandidate, 'currentStep' | 'stepKey'>): { key: string; left: number } {
  const i = resumeStep(c.currentStep, c.stepKey)
  return { key: WIZARD_STEPS[i].key, left: WIZARD_STEPS.length - i }
}
