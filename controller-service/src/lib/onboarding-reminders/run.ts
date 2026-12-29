import { controlPlanePool } from '@/lib/tenant-registry'
import { isSystemOwnerEmail } from '@/lib/auth/system-owners'
import { mailFor } from '@/lib/email/recipient'
import { sendOnboardingReminderEmail } from '@/lib/shared/ecom-emails'
import { heldSql, inTurn, pauseDays } from '@controller/lib/ecom-campaigns/pause'
import { newToken } from '@controller/lib/ecom-campaigns/tracking'
import { ONBOARDING_REMINDERS, isAutomationOn } from './automation'
import { reminderContent } from './content'
import { dueReminder, inSendWindow, type ReminderCandidate } from './select'

// Hourly (CRON_JOBS onboarding_reminders): a "finish setting up your store" email to owners who stopped part-way
// through onboarding. Who is due is select.ts; this finds the rows, claims each send in onboarding_reminders (so nothing
// repeats, even with two runs at once) and mails it. Same people as the campaign "Sign-up leads" source, minus anyone on
// the unsubscribe list, platform staff and the platform's own accounts, and not while the pause between two automatic
// messages holds them (ecom-campaigns/pause.ts). Never beside a campaign run, which writes to the same people.

export const BATCH = 200
/** Rows read per run; the rest wait for the next one. */
const READ = 1000
/** A campaign run ends within a minute (engine.ts). */
const TURN_WAIT_MS = 100_000

interface Row {
  owner_id: string
  email: string
  name: string | null
  preferred_locale: string | null
  status: string
  current_step: number | null
  step_key: string | null
  draft_created_at: Date
  draft_updated_at: Date
  sent: { number: number; draft_updated_at: string; sent_at: string }[]
}

// Owners with no store whose newest draft is still a draft, a day or more idle and under 30 days old: the cheap part of
// the rules; select.ts decides which reminder, if any, each is due.
const CANDIDATES = `
  WITH ${heldSql('$1::int')}
  SELECT o.id AS owner_id, o.email, o.name, o.preferred_locale, d.status, d.current_step, d.data->>'stepId' AS step_key,
         d.created_at AS draft_created_at, d.updated_at AS draft_updated_at,
         COALESCE((SELECT json_agg(json_build_object('number', r.reminder_number, 'draft_updated_at', r.draft_updated_at, 'sent_at', r.sent_at))
                     FROM onboarding_reminders r WHERE r.owner_id = o.id), '[]'::json) AS sent
    FROM owners o
    JOIN LATERAL (SELECT * FROM onboarding_drafts d WHERE d.owner_id = o.id ORDER BY d.updated_at DESC LIMIT 1) d ON true
   WHERE d.status = 'draft'
     -- Waitlisted owners (a country not open yet) have nothing to finish.
     AND COALESCE(d.data->'region'->>'waitlist', '') <> 'true'
     AND COALESCE(o.email, '') <> ''
     AND d.updated_at <= now() - interval '24 hours'
     AND d.created_at > now() - interval '30 days'
     AND NOT EXISTS (SELECT 1 FROM owner_tenants ot WHERE ot.owner_id = o.id)
     -- A customer merged into another has its businesses there.
     AND o.merged_into IS NULL
     AND NOT EXISTS (SELECT 1 FROM ecom_marketing_suppressions s WHERE s.channel = 'email' AND s.value = lower(o.email))
     AND NOT EXISTS (SELECT 1 FROM controller_users cu WHERE lower(cu.email) = lower(o.email))
     AND (SELECT count(*) FROM onboarding_reminders r WHERE r.owner_id = o.id) < 2
     AND NOT EXISTS (SELECT 1 FROM held h WHERE h.address = lower(o.email))
   ORDER BY d.updated_at
   LIMIT ${READ}`

// The claim. It re-checks the rules that can change between the read and now (submitted, store made, unsubscribed, back
// on the draft), so a row only comes back when this run may send; the unique (owner, number) stops a second run.
const CLAIM = `
  INSERT INTO onboarding_reminders (owner_id, reminder_number, draft_updated_at, token)
  SELECT $1::uuid, $2::smallint, d.updated_at, $4::text FROM onboarding_drafts d
   WHERE d.owner_id = $1 AND d.status = 'draft' AND date_trunc('milliseconds', d.updated_at) = date_trunc('milliseconds', $3::timestamptz)
     AND COALESCE(d.data->'region'->>'waitlist', '') <> 'true'
     AND NOT EXISTS (SELECT 1 FROM owner_tenants ot WHERE ot.owner_id = $1)
     AND NOT EXISTS (SELECT 1 FROM owners o JOIN ecom_marketing_suppressions s ON s.channel = 'email' AND s.value = lower(o.email) WHERE o.id = $1)
  ON CONFLICT (owner_id, reminder_number) DO NOTHING
  RETURNING token`

export interface ReminderRun {
  window: boolean
  /** The switch under Marketing > Campaigns > Automatic is off. */
  paused: boolean
  candidates: number
  sent: number
  failed: number
}

function toCandidate(r: Row): ReminderCandidate {
  return {
    status: r.status,
    currentStep: r.current_step,
    stepKey: r.step_key,
    draftCreatedAt: new Date(r.draft_created_at),
    draftUpdatedAt: new Date(r.draft_updated_at),
    sent: (r.sent ?? []).map(s => ({ number: s.number, draftUpdatedAt: new Date(s.draft_updated_at), sentAt: new Date(s.sent_at) })),
  }
}

async function mail(r: Row, number: 1 | 2, token: string): Promise<void> {
  const m = await mailFor('email.owner.onboardingReminder', { kind: 'owner', email: r.email, preferred: r.preferred_locale })
  const content = await reminderContent(m, { name: r.name, currentStep: r.current_step, stepKey: r.step_key }, number, token)
  await sendOnboardingReminderEmail({ ...content, to: r.email, ownerId: r.owner_id })
}

export async function runOnboardingReminders(now = new Date()): Promise<ReminderRun> {
  const none: ReminderRun = { window: inSendWindow(now), paused: false, candidates: 0, sent: 0, failed: 0 }
  if (!none.window) return none
  if (!(await isAutomationOn(ONBOARDING_REMINDERS))) return { ...none, paused: true }
  const run = await inTurn(() => remind(none, now), TURN_WAIT_MS)
  if (!run) throw new Error('A campaign run did not end; the reminders wait for the next hour')
  return run
}

async function remind(none: ReminderRun, now: Date): Promise<ReminderRun> {
  const run = { ...none }
  const pool = controlPlanePool()
  const rows = (await pool.query<Row>(CANDIDATES, [await pauseDays()])).rows
  run.candidates = rows.length
  for (const r of rows) {
    if (run.sent + run.failed >= BATCH) break
    if (isSystemOwnerEmail(r.email)) continue
    const number = dueReminder(toCandidate(r), now)
    if (!number) continue
    const claim = await pool.query(CLAIM, [r.owner_id, number, new Date(r.draft_updated_at), newToken()])
    const token: string | undefined = claim.rows[0]?.token
    if (!token) continue
    try {
      await mail(r, number, token)
      run.sent++
    } catch (e) {
      // Not sent, so not recorded: the next run tries again.
      await pool.query(`DELETE FROM onboarding_reminders WHERE owner_id = $1 AND reminder_number = $2`, [r.owner_id, number]).catch(() => {})
      console.warn('[onboarding-reminders] send failed', r.owner_id, (e as Error)?.message)
      run.failed++
    }
  }
  return run
}
