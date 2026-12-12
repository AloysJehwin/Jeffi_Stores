import { queryMany } from '@/lib/shared/db'
import { sendAuditedMail } from '@/lib/shared/mail-audit'

export const REMIND_MIN = 15

/** Emails attendees of meetings starting within REMIND_MIN minutes, once each, then stamps reminder_sent_at. */
export async function sendMeetingReminders(): Promise<{ meetings: number; sent: number }> {
  const due = await queryMany<any>(
    `UPDATE team_meetings SET reminder_sent_at = now()
      WHERE status = 'scheduled' AND reminder_sent_at IS NULL AND starts_at > now() AND starts_at <= now() + ($1 || ' minutes')::interval
      RETURNING id, title, starts_at, timezone, meet_url`,
    [String(REMIND_MIN)]
  )
  let sent = 0
  for (const m of due) {
    const to = await queryMany<{ email: string }>(
      `SELECT DISTINCT email FROM (
         SELECT email FROM team_meeting_attendees WHERE meeting_id = $1
         UNION SELECT u.email FROM team_meetings t JOIN admins a ON a.id = t.created_by JOIN users u ON u.id = a.user_id WHERE t.id = $1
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

