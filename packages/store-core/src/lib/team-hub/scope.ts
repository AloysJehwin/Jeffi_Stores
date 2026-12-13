import { query, queryOne, queryMany } from '@/lib/shared/db'
import { createAdminNotification } from '@/lib/shared/admin-notify'
import { resolveTenantId } from '@/lib/tenancy/tenant-context'

// Everything that differs between a store's Team hub (its admins) and another app's (the controller's staff):
// the database, the tables, how a member row and its display name are read, the pub/sub namespace.

export interface TeamDb {
  query: (text: string, params?: any[]) => Promise<any>
  queryOne: <T = any>(text: string, params?: any[]) => Promise<T | null>
  queryMany: <T = any>(text: string, params?: any[]) => Promise<T[]>
}

export interface TeamTables {
  channels: string
  members: string
  messages: string
  meetings: string
  attendees: string
  google: string
  /** Tasks table; absent when the app has no tasks. */
  tasks?: string
}

/** Member rows are aliased `a` (the id), with `u` for the user row where the identity is split across two tables. */
export interface TeamUsers {
  /** `FROM`-clause fragment: the member table (and its user join) as a, u. */
  from: string
  /** Join added to a query from a column that holds a member id (inner or left). */
  join: (idColumn: string, kind?: 'INNER' | 'LEFT') => string
  nameSql: string
  emailSql: string
  roleSql: string
  /** Boolean SQL over `a`: an active member that belongs in the directory and can be added to channels. */
  activeSql: string
  /** Same, for a bare member row without the directory-only exclusions (adding to a group). */
  memberSql: string
}

export interface TeamNotice {
  type: string
  title: string
  message: string
  link: string
  recipientId: string
}

export interface TeamScope {
  db: TeamDb
  tables: TeamTables
  users: TeamUsers
  /** Pub/sub and presence namespace, e.g. `team:<tenant>`; resolved per call. */
  realm: () => Promise<string>
  oauthCallbackPath: string
  /** The in-app Team hub page, for notification links. */
  pagePath: string
  /** Bucket folder for uploads: `<uploadPrefix>/<member id>/<uuid>.<ext>`. */
  uploadPrefix: string
  /** Messages may carry shared business records (the store admin only). */
  records?: boolean
  /** Bell notification for a mention or a first DM; absent when the app has no bell. */
  notify?: (n: TeamNotice) => Promise<void>
}

const ADMIN_NAME = `COALESCE(NULLIF(TRIM(COALESCE(u.first_name, '') || ' ' || COALESCE(u.last_name, '')), ''), u.email, 'Member')`

// Lazy wrappers keep vi.mock('@/lib/shared/db') working.
export const ADMIN_TEAM_SCOPE: TeamScope = {
  db: { query: (t, p) => query(t, p), queryOne: (t, p) => queryOne(t, p) as any, queryMany: (t, p) => queryMany(t, p) as any },
  tables: { channels: 'team_channels', members: 'team_channel_members', messages: 'team_messages', meetings: 'team_meetings', attendees: 'team_meeting_attendees', google: 'team_google_accounts', tasks: 'team_tasks' },
  users: {
    from: 'admins a JOIN users u ON u.id = a.user_id',
    join: (col, kind = 'INNER') => (kind === 'LEFT' ? `LEFT JOIN admins a ON a.id = ${col} LEFT JOIN users u ON u.id = a.user_id` : `JOIN admins a ON a.id = ${col} JOIN users u ON u.id = a.user_id`),
    nameSql: ADMIN_NAME,
    emailSql: 'u.email',
    roleSql: 'a.role',
    activeSql: `a.is_active IS NOT FALSE AND a.role IS DISTINCT FROM 'service_account'`,
    memberSql: 'a.is_active IS NOT FALSE',
  },
  realm: async () => `team:${(await resolveTenantId().catch(() => null)) || 'platform'}`,
  uploadPrefix: 'team-hub',
  records: true,
  oauthCallbackPath: '/api/admin/team-hub/google/callback',
  pagePath: '/admin/team-hub',
  notify: n =>
    createAdminNotification({ type: n.type, category: 'team', title: n.title, message: n.message, link: n.link, recipientAdminId: n.recipientId, scope: 'team_hub:read' }) as unknown as Promise<void>,
}
