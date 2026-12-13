import { sendGmail, isEmail } from '@/lib/google/gmail'
import { GMAIL_SEND_SCOPE } from '@/lib/google/oauth'
import { requireMember } from './channels'
import { accessTokenFor } from './google-account'
import { ADMIN_TEAM_SCOPE, type TeamScope } from './scope'
import { TeamHubError } from './types'

export const MAX_RECIPIENTS = 10

/** Plain-text summary of a channel's latest messages, oldest first. */
export async function channelDigest(adminId: string, channelId: string, limit = 30, s: TeamScope = ADMIN_TEAM_SCOPE): Promise<string> {
  await requireMember(channelId, adminId, s)
  const rows = await s.db.queryMany<{ body: string; created_at: string; author: string }>(
    `SELECT x.body, x.created_at, ${s.users.nameSql} AS author FROM ${s.tables.messages} x
       ${s.users.join('x.author_id', 'LEFT')}
      WHERE x.channel_id = $1 AND x.deleted_at IS NULL AND x.thread_root_id IS NULL ORDER BY x.created_at DESC LIMIT $2`,
    [channelId, Math.min(limit, 100)]
  )
  return rows
    .reverse()
    .map(r => `${new Date(r.created_at).toISOString().slice(0, 16).replace('T', ' ')} UTC  ${r.author}: ${r.body}`)
    .join('\n')
}

/** Sends through the caller's own Gmail, to addresses they typed. */
export async function sendTeamEmail(adminId: string, input: { to: string[]; subject: string; body?: string; channelId?: string }, s: TeamScope = ADMIN_TEAM_SCOPE): Promise<{ id: string }> {
  const to = [...new Set(input.to.map(e => e.trim().toLowerCase()).filter(Boolean))]
  if (!to.length) throw new TeamHubError(400, 'Add at least one recipient')
  if (to.length > MAX_RECIPIENTS) throw new TeamHubError(400, `At most ${MAX_RECIPIENTS} recipients`)
  if (to.some(e => !isEmail(e))) throw new TeamHubError(400, 'Check the email addresses')
  const subject = input.subject.trim().slice(0, 200)
  if (!subject) throw new TeamHubError(400, 'Add a subject')
  const parts = [input.body?.trim() ?? '']
  if (input.channelId) parts.push(await channelDigest(adminId, input.channelId, 30, s))
  const text = parts.filter(Boolean).join('\n\n')
  if (!text) throw new TeamHubError(400, 'Write something to send')
  const g = await accessTokenFor(adminId, GMAIL_SEND_SCOPE, s)
  if (!g) throw new TeamHubError(409, 'Connect Google to send email')
  return sendGmail(g.token, { from: g.email, to, subject, text })
}
