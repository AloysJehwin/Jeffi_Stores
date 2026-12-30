import type { Pool } from 'pg'
import { TENANT_DB_NAME, nodeDbHost, withTenantAdminPool } from './tenant-admin-pool'
import { getOrCreateTenantDbAppPassword } from './tenant-db-secret'

// jeffi_app: the login a store's pods use on its own Postgres. Rows only, no schema changes (the flagship's
// infra/deploy/k8s/db/app-roles.sql, without the scenario reader). The admin `jeffi` creates tables, so its future
// tables and sequences carry the grants.

export const NODE_APP_USER = 'jeffi_app'

const GRANTS = [
  `SELECT format('GRANT CONNECT ON DATABASE %I TO ${NODE_APP_USER}', current_database())`,
  `GRANT USAGE ON SCHEMA public TO ${NODE_APP_USER}`,
  `GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${NODE_APP_USER}`,
  `GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO ${NODE_APP_USER}`,
  `ALTER DEFAULT PRIVILEGES FOR ROLE jeffi IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${NODE_APP_USER}`,
  `ALTER DEFAULT PRIVILEGES FOR ROLE jeffi IN SCHEMA public GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO ${NODE_APP_USER}`,
]

/**
 * Create or refresh jeffi_app on the store's database (`pool` is the admin's, on that database): the role, its
 * password and its grants. Idempotent; run after the database exists and after every schema apply so new tables
 * are covered. The password statement is built server-side (%L quoting) and run with statement logging off.
 */
export async function ensureNodeAppRole(pool: Pool, appPassword: string): Promise<void> {
  const client = await pool.connect()
  try {
    await client.query(`SET log_statement = 'none'`)
    await client.query(`SET log_min_error_statement = 'panic'`)
    const exists = await client.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [NODE_APP_USER])
    const attrs = 'LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS INHERIT'
    const sql = (await client.query<{ s: string }>(`SELECT format('%s ROLE ${NODE_APP_USER} WITH ${attrs} PASSWORD %L', $1::text, $2::text) AS s`, [exists.rowCount ? 'ALTER' : 'CREATE', appPassword])).rows[0].s
    await client.query(sql)
    for (const g of GRANTS) {
      const r = await client.query(g)
      if (g.startsWith('SELECT')) await client.query(r.rows[0].format)
    }
  } finally {
    await client.query('RESET log_statement').catch(() => {})
    await client.query('RESET log_min_error_statement').catch(() => {})
    client.release()
  }
}

/** ensureNodeAppRole on a store's database from its slug (provisioning, right after CREATE DATABASE). */
export async function ensureStoreAppRole(slug: string, dbPassword?: string, dbName = TENANT_DB_NAME): Promise<void> {
  const appPassword = await getOrCreateTenantDbAppPassword(slug)
  await withTenantAdminPool({ endpoint: nodeDbHost(slug), dbName, iamAuth: false, dbSecretRef: `jeffi/tenant-db/${slug}`, ...(dbPassword ? { dbPassword } : {}) }, pool => ensureNodeAppRole(pool, appPassword))
}
