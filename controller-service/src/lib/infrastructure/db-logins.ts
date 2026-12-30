import { controlPlanePool } from '@/lib/tenant-registry'
import { managedDbHost } from './flagship-db'

// Who may log in to the flagship database, and how: the services' login from anywhere in the cluster; the
// owner/migrator and the admin only through kubectl port-forward (the release scripts land on the pod's loopback),
// or as the 4-hourly pg_dump (infra/deploy/k8s/overlays/azure/postgres.yaml, '0 */4 * * *' UTC) within its hour. Anything
// else, and any login role or superuser beyond these, is reported (connection logging has the full history).
// On the managed server (infra/deploy/azure/postgres) every client arrives from the core's address (pods, and the tailnet
// route it masquerades), so no address marks a release: the scripts name themselves (application_name, set by
// infra/deploy/k8s/db/lib.sh), and Microsoft's own roles log in, azuresu its only superuser.

export const APP_ROLE = 'jeffi_app'
const PORT_FORWARD_ROLES = new Set(['app_user', 'jeffiadmin'])
const LOGIN_ROLES = [APP_ROLE, ...PORT_FORWARD_ROLES]
const SUPERUSERS = ['jeffiadmin']
const LOOPBACK = new Set(['127.0.0.1', '::1'])
const DUMP_APPS = new Set(['pg_dump', 'pg_dumpall'])
export const RELEASE_APP = 'jeffi-release'
const AZURE_ROLES = ['azuresu', 'replication']
const AZURE_SUPERUSERS = ['azuresu']

export interface DbSession {
  usename: string
  client: string | null
  application: string | null
  started: Date
}

export function isExpectedSession(s: DbSession, managed = false): boolean {
  if (s.usename === APP_ROLE || (managed && AZURE_ROLES.includes(s.usename))) return true
  if (!PORT_FORWARD_ROLES.has(s.usename)) return false
  if (managed ? s.application === RELEASE_APP : s.client != null && LOOPBACK.has(s.client)) return true
  return DUMP_APPS.has(s.application ?? '') && s.started.getUTCHours() % 4 === 0
}

export interface LoginReport {
  sessions: DbSession[]
  roles: string[]
  managed?: boolean
}

/**
 * Sessions opened in the last `windowSec` (the cron runs every 5 minutes; the window overlaps by a minute) that
 * aren't expected; roles only on the hour's first run, so a standing one is mailed hourly, not every 5 minutes.
 */
export async function unexpectedDbLogins(windowSec: number, now = new Date(), managed = managedDbHost() !== null): Promise<LoginReport> {
  const pool = controlPlanePool()
  const { rows } = await pool.query<DbSession>('SELECT usename, client, application, started FROM public.db_login_sessions($1)', [windowSec])
  const sessions = rows.filter(s => !isExpectedSession(s, managed))
  let roles: string[] = []
  if (now.getUTCMinutes() < 5) {
    const r = await pool.query<{ rolname: string }>(
      `SELECT rolname FROM pg_roles
        WHERE (rolcanlogin AND NOT rolname = ANY($1::text[])) OR (rolsuper AND NOT rolname = ANY($2::text[]))
        ORDER BY rolname`,
      managed ? [[...LOGIN_ROLES, ...AZURE_ROLES], AZURE_SUPERUSERS] : [LOGIN_ROLES, SUPERUSERS]
    )
    roles = r.rows.map(x => x.rolname)
  }
  return { sessions, roles, managed }
}

export function loginReportBody(r: LoginReport): string {
  const lines: string[] = []
  for (const s of r.sessions) {
    lines.push(`${s.usename} from ${s.client ?? 'the pod socket'} (${s.application || 'no application name'}) at ${s.started.toISOString()}`)
  }
  if (r.roles.length) lines.push(`Login or superuser roles outside the expected set: ${r.roles.join(', ')}`)
  lines.push(
    '',
    r.managed
      ? 'The managed server logs every connection (log_connections): Azure portal → the server → Server logs (7 days).'
      : 'The flagship Postgres logs every connection (log_connections): Coroot → Logs, flagship-postgres.'
  )
  return lines.join('\n')
}
