import { listMembers } from './directory'
import { ADMIN_TEAM_SCOPE, type TeamScope } from './scope'

export interface TeamHubOverview {
  online: number
  members: number
  unread: number
  channels: number
  upcomingMeetings: number
  busiest: { name: string; messages: number }[]
  nextMeetings: { id: string; title: string; startsAt: string; meetUrl: string | null }[]
}

export async function getTeamHubOverview(adminId: string, s: TeamScope = ADMIN_TEAM_SCOPE): Promise<TeamHubOverview> {
  const t = s.tables
  const [people, mine, meetings, busiest, next] = await Promise.all([
    listMembers(s),
    s.db.queryOne<{ channels: string; unread: string }>(
      `SELECT COUNT(*) AS channels,
              COALESCE(SUM((SELECT COUNT(*) FROM ${t.messages} x WHERE x.channel_id = c.id AND x.deleted_at IS NULL
                AND x.author_id IS DISTINCT FROM $1 AND x.created_at > m.last_read_at)), 0) AS unread
         FROM ${t.members} m JOIN ${t.channels} c ON c.id = m.channel_id AND c.archived_at IS NULL WHERE m.admin_id = $1`,
      [adminId]
    ),
    s.db.queryOne<{ n: string }>(
      `SELECT COUNT(*) AS n FROM ${t.meetings} m WHERE m.status = 'scheduled' AND m.ends_at >= now()
          AND (m.created_by = $1 OR EXISTS (SELECT 1 FROM ${t.attendees} t WHERE t.meeting_id = m.id AND t.admin_id = $1))`,
      [adminId]
    ),
    s.db.queryMany<{ name: string; n: string }>(
      `SELECT ${s.users.nameSql} AS name, COUNT(*) AS n FROM ${t.messages} x
         ${s.users.join('x.author_id')}
        WHERE x.created_at > now() - interval '7 days' AND x.deleted_at IS NULL
          AND x.channel_id IN (SELECT channel_id FROM ${t.members} WHERE admin_id = $1)
        GROUP BY name ORDER BY n DESC LIMIT 5`,
      [adminId]
    ),
    s.db.queryMany<any>(
      `SELECT m.id, m.title, m.starts_at, m.meet_url FROM ${t.meetings} m
        WHERE m.status = 'scheduled' AND m.ends_at >= now()
          AND (m.created_by = $1 OR EXISTS (SELECT 1 FROM ${t.attendees} t WHERE t.meeting_id = m.id AND t.admin_id = $1))
        ORDER BY m.starts_at LIMIT 5`,
      [adminId]
    ),
  ])
  return {
    online: people.filter(p => p.online).length,
    members: people.length,
    unread: Number(mine?.unread) || 0,
    channels: Number(mine?.channels) || 0,
    upcomingMeetings: Number(meetings?.n) || 0,
    busiest: busiest.map(r => ({ name: r.name, messages: Number(r.n) })),
    nextMeetings: next.map(r => ({ id: r.id, title: r.title, startsAt: r.starts_at, meetUrl: r.meet_url ?? null })),
  }
}
