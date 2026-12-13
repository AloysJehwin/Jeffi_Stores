import { controlPlanePool } from '@/lib/tenant-registry'
import type { TeamScope } from '@/lib/team-hub/scope'

// The controller's Team hub: staff are controller_users, the tables are ctl_team_*, in the platform DB.

const pool = () => controlPlanePool()

export const CONTROLLER_TEAM_SCOPE: TeamScope = {
  db: {
    query: (t, p) => pool().query(t, p),
    queryOne: async (t, p) => (await pool().query(t, p)).rows[0] ?? null,
    queryMany: async (t, p) => (await pool().query(t, p)).rows,
  },
  tables: { channels: 'ctl_team_channels', members: 'ctl_team_channel_members', messages: 'ctl_team_messages', meetings: 'ctl_team_meetings', attendees: 'ctl_team_meeting_attendees', google: 'ctl_team_google_accounts' },
  users: {
    from: 'controller_users a',
    join: (col, kind = 'INNER') => `${kind === 'LEFT' ? 'LEFT JOIN' : 'JOIN'} controller_users a ON a.id = ${col}`,
    nameSql: `COALESCE(NULLIF(TRIM(a.name), ''), a.email, 'Member')`,
    emailSql: 'a.email',
    roleSql: 'a.role',
    activeSql: `a.status = 'active' AND a.suspended_at IS NULL AND a.removed_at IS NULL`,
    memberSql: `a.status = 'active' AND a.suspended_at IS NULL AND a.removed_at IS NULL`,
  },
  realm: async () => 'ctlteam',
  uploadPrefix: 'controller-team-hub',
  oauthCallbackPath: '/api/controller/team-hub/google/callback',
  pagePath: '/team-hub',
}
