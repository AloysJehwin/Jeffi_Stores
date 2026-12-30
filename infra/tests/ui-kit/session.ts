// Mints signed-in sessions for the browser UI tests with the apps' own session engine (createSession), on a test DB
// only, and writes a Playwright storage-state file per app. global-setup.ts runs this under tsx:
//   npx tsx --tsconfig infra/tests/responsive/tsconfig.sweep.json infra/tests/ui-kit/session.ts <admin|controller|business>
// admin: admin_sid for the seeded store owner (infra/scripts/seed-test-db.sql). controller: that admin session on localhost
// plus a controller session (controller_sid) on controller.localhost for an active controller administrator
// (controller_users, created here if missing; the controller never takes admin sessions). business: business_sid for the
// seeded approved business account.
import fs from 'node:fs'
import path from 'node:path'
import { loadLocalEnv } from '../responsive/env'

export const SESSION_APPS = ['admin', 'controller', 'business'] as const
export type SessionApp = (typeof SESSION_APPS)[number]

/** Where the app's storage state lives; specs use test.use({ storageState: storageStatePath('admin') }). */
export const storageStatePath = (app: SessionApp) => path.join('infra', 'tests', 'ui-output', `${app}-state.json`)

const BUSINESS_EMAIL = 'uitest-business@jeffi.test'
const CONTROLLER_EMAIL = 'uitest-controller@jeffi.test'
const TTL_S = 3600

function assertTestDb(): void {
  const url = process.env.DATABASE_URL
  if (!url) throw new Error('DATABASE_URL is not set')
  // Sessions are written to auth_sessions and controller_sessions: never on a real store's DB.
  if (!/test/i.test(new URL(url).pathname)) throw new Error(`refusing to mint sessions on ${new URL(url).pathname.slice(1)}: point DATABASE_URL at jeffi_test`)
}

async function mint(app: SessionApp): Promise<{ name: string; value: string; controller?: string }> {
  const { createSession } = await import('@/lib/auth/auth-sessions')
  const { queryOne } = await import('@/lib/shared/db')
  if (app === 'business') {
    const u = await queryOne<{ id: string }>(
      `SELECT u.id FROM users u JOIN business_profiles b ON b.user_id = u.id WHERE u.email = $1 AND u.user_type = 'business' AND b.approval_status = 'approved'`,
      [BUSINESS_EMAIL]
    )
    if (!u) throw new Error('no approved business account in the DB (seed jeffi_test with infra/scripts/seed-test-db.sql)')
    const { sid } = await createSession({ principalType: 'business', principalId: u.id, ttlSeconds: TTL_S, approvalStatus: 'approved', scopes: [] })
    return { name: 'business_sid', value: sid }
  }
  const admin = await queryOne<{ id: string; role: string }>(`SELECT id, role FROM admins WHERE is_active = true AND role = 'super_admin' ORDER BY created_at LIMIT 1`)
  if (!admin) throw new Error('no active store owner (super_admin) in the DB (seed jeffi_test with infra/scripts/seed-test-db.sql)')
  const { sid } = await createSession({ principalType: 'admin', principalId: admin.id, ttlSeconds: TTL_S, role: admin.role, scopes: ['*'] })
  if (app !== 'controller') return { name: 'admin_sid', value: sid }
  // The controller has its own identity: an onboarded administrator in controller_users, with its own session.
  const member = await queryOne<{ id: string }>(
    `INSERT INTO controller_users (email, name, role, status, email_verified_at, totp_step_at, recovery_codes_at, terms_accepted_at, onboarded_at)
     VALUES ($1, 'UI test', 'administrator', 'active', now(), now(), now(), now(), now())
     ON CONFLICT (email) DO UPDATE SET status = 'active', role = 'administrator' RETURNING id::text`,
    [CONTROLLER_EMAIL]
  )
  if (!member) throw new Error('could not create the controller test member (apply the controller schema to jeffi_test)')
  const { createControllerSession } = await import('@/lib/controller-auth/sessions')
  const c = await createControllerSession({ userId: member.id, methods: ['email_otp', 'passkey'], stepUpMethod: 'passkey' })
  return { name: 'admin_sid', value: sid, controller: c.sid }
}

export async function writeStorageState(app: SessionApp): Promise<string> {
  assertTestDb()
  const { name, value, controller } = await mint(app)
  const file = storageStatePath(app)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const expires = Math.floor(Date.now() / 1000) + TTL_S
  // Cookies ignore the port, so one state serves every localhost app the session is valid on. The admin panel lives
  // only on admin.localhost (as on admin.<root>), and the controller's pages on controller.localhost, each host-only.
  const jar = [
    { name, value, domain: 'localhost' },
    ...(name === 'admin_sid' ? [{ name, value, domain: 'admin.localhost' }] : []),
    ...(controller ? [{ name: 'controller_sid', value: controller, domain: 'controller.localhost' }] : []),
  ]
  const cookies = jar.map(c => ({ ...c, path: '/', expires, httpOnly: true, secure: false, sameSite: 'Lax' }))
  fs.writeFileSync(file, JSON.stringify({ cookies, origins: [] }, null, 2))
  return file
}

if (process.argv[1]?.endsWith('infra/tests/ui-kit/session.ts')) {
  loadLocalEnv()
  const app = process.argv[2] as SessionApp
  if (!SESSION_APPS.includes(app)) {
    console.error(`usage: session.ts ${SESSION_APPS.join('|')}`)
    process.exit(1)
  }
  writeStorageState(app)
    .then(f => {
      process.stdout.write(`[ui-kit] ${app} session written to ${f} on ${new URL(process.env.DATABASE_URL!).pathname.slice(1)}\n`)
      process.exit(0)
    })
    .catch(err => {
      console.error('[ui-kit] session failed:', err instanceof Error ? err.message : err)
      process.exit(1)
    })
}
