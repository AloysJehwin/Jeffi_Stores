import { sendAuditedMail } from '@/lib/shared/mail-audit'
import { ADMIN_TEAM_SCOPE, type TeamScope } from './scope'

export const REMIND_MIN = 15

/** Emails attendees of meetings starting within REMIND_MIN minutes, once each, then stamps reminder_sent_at. */
export async function sendMeetingReminders(s: TeamScope = ADMIN_TEAM_SCOPE): Promise<{ meetings: number; sent: number }> {
  const due = await s.db.queryMany<any>(
    `UPDATE ${s.tables.meetings} SET reminder_sent_at = now()
      WHERE status = 'scheduled' AND reminder_sent_at IS NULL AND starts_at > now() AND starts_at <= now() + ($1 || ' minutes')::interval
      RETURNING id, title, starts_at, timezone, meet_url`,
    [String(REMIND_MIN)]
  )
  let sent = 0
  for (const m of due) {
    const to = await s.db.queryMany<{ email: string }>(
      `SELECT DISTINCT email FROM (
         SELECT email FROM ${s.tables.attendees} WHERE meeting_id = $1
         UNION SELECT ${s.users.emailSql} FROM ${s.tables.meetings} t ${s.users.join('t.created_by')} WHERE t.id = $1
       ) x WHERE email IS NOT NULL`,
      [m.id]
    )
    const when = new Date(m.starts_at).toLocaleString('en-IN', { timeZone: m.timezone, dateStyle: 'medium', timeStyle: 'short' })
    const text = `${m.title} starts at ${when} (${m.timezone}).${m.meet_url ? `\nJoin: ${m.meet_url}` : ''}`
    for (const r of to) {
      try {
        await sendAuditedMail({ to: r.email, subject: `Starting soon: ${m.title}`, text, kind: 'team_meeting_reminder', entityType: 'team_meeting', entityId: m.id })
        sent++
      } catch {
        /* the next attendee still gets theirs */
      }
    }
  }
  return { meetings: due.length, sent }
}

