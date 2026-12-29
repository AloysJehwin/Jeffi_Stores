// Local Postgres steps for infra/scripts/onboarding.mjs, all through psql. Callers refuse non-local URLs first.
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { at, capture } from './env.mjs'

export const CORE_TABLES = ['products', 'orders', 'users', 'admins', 'auth_sessions', 'tenants', 'plans']

export const dbName = url => decodeURIComponent(new URL(url).pathname.slice(1))

// Connection details go in PG* variables so a password never shows in the process list.
export function pgEnv(url, database) {
  const u = new URL(url)
  const env = {
    ...process.env,
    PGHOST: u.searchParams.get('host') || u.hostname.replace(/^\[|\]$/g, '') || 'localhost',
    PGPORT: u.port || '5432',
    PGDATABASE: database || dbName(url),
    PGSSLMODE: 'disable',
  }
  if (u.username) env.PGUSER = decodeURIComponent(u.username)
  if (u.password) env.PGPASSWORD = decodeURIComponent(u.password)
  return env
}

// SQL goes on stdin so psql expands :'name' variables.
export function query(url, sql, { database, vars = {} } = {}) {
  const args = ['-X', '-q', '-t', '-A', '-w', '-v', 'ON_ERROR_STOP=1']
  for (const [k, v] of Object.entries(vars)) args.push('-v', `${k}=${v}`)
  const r = capture('psql', args, { env: pgEnv(url, database), input: sql })
  return { ok: !r.error && r.status === 0, out: (r.stdout || '').trim(), err: (r.stderr || r.error?.message || '').trim() }
}

export function serverInfo(url) {
  const r = query(url, "select current_setting('server_version_num')::int / 10000, (select count(*) from pg_available_extensions where name = 'vector')", {
    database: 'postgres',
  })
  if (!r.ok) return { up: false, error: r.err }
  const [major, vector] = r.out.split('|')
  return { up: true, major: Number(major), vector: vector === '1' }
}

export function databaseExists(url, name) {
  return query(url, "select 1 from pg_database where datname = :'name'", { database: 'postgres', vars: { name } })
}

export function ensureDatabase(url, name) {
  if (!/^[A-Za-z0-9_-]+$/.test(name)) return { ok: false, err: `unsafe database name "${name}"` }
  const found = databaseExists(url, name)
  if (!found.ok || found.out === '1') return { ...found, created: false }
  const made = query(url, `create database "${name}"`, { database: 'postgres' })
  return { ...made, created: made.ok }
}

export function missingTables(url) {
  const r = query(url, "select t from unnest(string_to_array(:'list', ',')) t where to_regclass('public.' || t) is null", {
    vars: { list: CORE_TABLES.join(',') },
  })
  return r.ok ? r.out.split('\n').filter(Boolean) : CORE_TABLES
}

// Platform and control-plane sets together: every table first, then functions ... foreign keys across both.
export async function loadSchema(url) {
  const { schemaFiles, TAIL } = await import(pathToFileURL(at('infra', 'scripts', 'db-files.mjs')).href)
  const files = [...schemaFiles('platform'), ...schemaFiles('control-plane')]
  const isTail = f => TAIL.includes(path.basename(f)) && path.basename(path.dirname(f)) !== 'tables'
  const ordered = [...files.filter(f => !isTail(f)), ...TAIL.flatMap(t => files.filter(f => isTail(f) && path.basename(f) === t))]
  const r = capture('psql', ['-X', '-q', '-w', '-v', 'ON_ERROR_STOP=0', ...ordered.flatMap(f => ['-f', f])], { env: pgEnv(url) })
  const errors = (r.stderr || r.error?.message || '').split('\n').filter(l => /\bERROR:/.test(l))
  return { ok: !r.error, files: ordered.length, errors }
}

export async function seedReference(url) {
  const { seedFiles } = await import(pathToFileURL(at('infra', 'scripts', 'db-files.mjs')).href)
  for (const file of seedFiles()) {
    const r = capture('psql', ['-X', '-q', '-w', '-v', 'ON_ERROR_STOP=1', '-f', file], { env: pgEnv(url) })
    if (r.status !== 0) return { ok: false, err: `${path.basename(file)}: ${(r.stderr || r.error?.message || '').slice(0, 300)}` }
  }
  return { ok: true }
}

// The flagship's own store row (plan scopes come from it). Same rows as the 2026-12-01_flagship_tenant_row migration,
// but never changing a row that is already there.
export function ensureFlagshipTenant(url) {
  return query(
    url,
    `INSERT INTO tenants (id, slug, display_name, plan_id, status, subscription_status, kind, cloud, payment_required, service_types, messaging_addon)
     VALUES ('00000000-0000-0000-0000-000000000000', 'platform', 'Jeffi Stores', (SELECT id FROM plans WHERE slug = 'enterprise'),
             'active', 'active', 'flagship', 'azure', false, '{store,messaging,documents}', 'both')
     ON CONFLICT DO NOTHING;
     INSERT INTO tenant_wallets (tenant_id, unlimited) VALUES ('00000000-0000-0000-0000-000000000000', true)
     ON CONFLICT DO NOTHING;`
  )
}

// A throwaway local super_admin; the sign-in code in development is fixed.
export function ensureLocalAdmin(url, email) {
  return query(
    url,
    `INSERT INTO users (email, first_name, last_name, is_active, user_type)
     VALUES (:'email', 'Local', 'Admin', true, 'customer')
     ON CONFLICT (email, user_type) DO UPDATE SET is_active = true;
     INSERT INTO admins (user_id, role, scopes, is_active)
     SELECT id, 'super_admin',
            coalesce((SELECT jsonb_agg(DISTINCT scope_key) FROM plan_features), '["dashboard:read","settings:read"]'::jsonb), true
     FROM users WHERE email = :'email' AND user_type = 'customer'
     ON CONFLICT (user_id) DO UPDATE SET is_active = true;`,
    { vars: { email } }
  )
}
