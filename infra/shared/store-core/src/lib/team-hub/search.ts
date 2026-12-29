import { requireMember } from './channels'
import { presignAttachments, selectSql, toMessage } from './messages'
import { ADMIN_TEAM_SCOPE, type TeamScope } from './scope'
import { TeamHubError, type TeamMessage } from './types'

export interface SearchResult {
  message: TeamMessage
  channelId: string
  channelName: string
}

const like = (v: string) => `%${v.replace(/[\\%_]/g, c => `\\${c}`)}%`

/** Messages (body) or files (attachment name) in the channels the member belongs to, newest first. */
export async function searchMessages(
  adminId: string,
  input: { q: string; channelId?: string | null; type?: 'messages' | 'files' },
  s: TeamScope = ADMIN_TEAM_SCOPE
): Promise<SearchResult[]> {
  const q = input.q.trim()
  if (q.length < 2) throw new TeamHubError(400, 'Type at least 2 characters')
  const t = s.tables
  const params: unknown[] = [adminId, like(q)]
  let where = input.type === 'files' ? `EXISTS (SELECT 1 FROM jsonb_array_elements(x.attachments) att WHERE att->>'name' ILIKE $2)` : `x.body ILIKE $2`
  if (input.channelId) {
    await requireMember(input.channelId, adminId, s)
    params.push(input.channelId)
    where += ` AND x.channel_id = $${params.length}`
  }
  const dmName = `(SELECT ${s.users.nameSql} FROM ${t.members} om ${s.users.join('om.admin_id')} WHERE om.channel_id = x.channel_id AND om.admin_id <> $1 LIMIT 1)`
  const rows = await s.db.queryMany<any>(
    `${selectSql(s, {
      cols: `c.kind AS channel_kind, c.name AS channel_name, ${dmName} AS dm_name`,
      joins: `JOIN ${t.channels} c ON c.id = x.channel_id AND c.archived_at IS NULL JOIN ${t.members} cm ON cm.channel_id = c.id AND cm.admin_id = $1`,
    })} WHERE x.deleted_at IS NULL AND ${where} ORDER BY x.created_at DESC, x.id DESC LIMIT 30`,
    params
  )
  const messages = await presignAttachments(rows.map(toMessage))
  return rows.map((r, i) => ({ message: messages[i], channelId: r.channel_id, channelName: r.channel_kind === 'dm' ? (r.dm_name ?? 'Direct message') : (r.channel_name ?? 'Group') }))
}
