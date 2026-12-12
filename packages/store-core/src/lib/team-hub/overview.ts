import { queryOne, queryMany } from '@/lib/shared/db'
import { listMembers } from './directory'
import { NAME_SQL } from './channels'

export interface TeamHubOverview {
  online: number
  members: number
  unread: number
  channels: number
  upcomingMeetings: number
  busiest: { name: string; messages: number }[]
  nextMeetings: { id: string; title: string; startsAt: string; meetUrl: string | null }[]
}

export async function getTeamHubOverview(adminId: string): Promise<TeamHubOverview> {
  const [people, mine, meetings, busiest, next] = await Promise.all([
    listMembers(),
    queryOne<{ channels: string; unread: string }>(
      `SELECT COUNT(*) AS channels,
              COALESCE(SUM((SELECT COUNT(*) FROM team_messages x WHERE x.channel_id = c.id AND x.deleted_at IS NULL
                AND x.author_id IS DISTINCT FROM $1 AND x.created_at > m.last_read_at)), 0) AS unread
         FROM team_channel_members m JOIN team_channels c ON c.id = m.channel_id AND c.archived_at IS NULL WHERE m.admin_id = $1`,
      [adminId]
    ),
    queryOne<{ n: string }>(
      `SELECT COUNT(*) AS n FROM team_meetings m WHERE m.status = 'scheduled' AND m.ends_at >= now()
          AND (m.created_by = $1 OR EXISTS (SELECT 1 FROM team_meeting_attendees t WHERE t.meeting_id = m.id AND t.admin_id = $1))`,
      [adminId]
    ),
    queryMany<{ name: string; n: string }>(
      `SELECT ${NAME_SQL} AS name, COUNT(*) AS n FROM team_messages x
         JOIN admins a ON a.id = x.author_id JOIN users u ON u.id = a.user_id
        WHERE x.created_at > now() - interval '7 days' AND x.deleted_at IS NULL
          AND x.channel_id IN (SELECT channel_id FROM team_channel_members WHERE admin_id = $1)
        GROUP BY name ORDER BY n DESC LIMIT 5`,
      [adminId]
    ),
    queryMany<any>(
      `SELECT m.id, m.title, m.starts_at, m.meet_url FROM team_meetings m
        WHERE m.status = 'scheduled' AND m.ends_at >= now()
          AND (m.created_by = $1 OR EXISTS (SELECT 1 FROM team_meeting_attendees t WHERE t.meeting_id = m.id AND t.admin_id = $1))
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
