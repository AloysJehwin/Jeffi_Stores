/* eslint-disable no-console */
// What live's provisioning engine does for a new store once its database is there, done by the engine itself: a job in
// the test registry, moved on by its own step runner. The steps that make AWS servers, databases, buckets and names have
// nothing to do here (compose.yml, cloud.sh), and no courier account is opened. Runs in the tools container, with the
// controller's settings: `before` the services move, `after` they are up. A finished job is left alone, so what a tester
// changed stays. The business is made up.
import { execFileSync } from 'node:child_process'
import { X509Certificate, createHash } from 'node:crypto'
import fs from 'node:fs'
import type { Pool } from 'pg'
import { PRESETS } from '@/lib/compute/presets'
import type { PipelineDef, StepId } from '@controller/lib/provisioning/pipeline'
import type { ProvisioningProvider } from '@controller/lib/provisioning/provider'
import { runnerOrders } from './runner-data'
import { isAbroad, testStore } from './stores'

const slug = process.env.SLUG!
const out = process.env.OUT!
const bucket = process.env.MEDIA_BUCKET!
const store = testStore(slug)
const OWNER = store.owner

const step = (id: StepId, label: string) => ({ id, label })
// The engine's order, but for the certificate: the admin asks for it as soon as it is up.
const PIPELINE: PipelineDef = {
  v: 2,
  jobs: [
    { id: 'storage', label: 'Storage & settings', steps: [step('write_infra', 'Save infrastructure'), step('generate_legals', 'Generate legal pages'), step('seed_settings', 'Copy store settings'), step('issue_owner_certificate', 'Issue owner certificate')] },
    { id: 'golive', label: 'Go live', steps: [step('activate', 'Go live')] },
    { id: 'crons', label: 'Scheduled jobs', steps: [step('connect_crons', 'Connect scheduled jobs')] },
    { id: 'site', label: 'Your site', steps: [step('build_site', 'Set up your pre-built site')] },
  ],
}

/** The controller's settings and secrets, as infra/deploy/load-secrets.mjs gives them to it. Before any import that reads them. */
async function asController() {
  for (const line of fs.readFileSync(`${out}/controller.env`, 'utf8').split('\n')) {
    const at = line.indexOf('=')
    if (at > 0) process.env[line.slice(0, at)] = line.slice(at + 1)
  }
  const { secrets } = await import('@/lib/secrets/index.mjs')
  for (const [k, v] of Object.entries(JSON.parse(await secrets().get('jeffi/production')) as Record<string, string>)) process.env[k] ??= v
  ;(globalThis as { React?: unknown }).React = await import('react') // tsx compiles the themes' JSX the old way
  process.env.PROVISIONING_PROVIDER = 'aws' // off it, the engine skips every step that needs a running store
}

async function owner(tenantId: string) {
  const r = await import('@/lib/tenant-registry')
  const o = await r.findOrCreateOwner(OWNER.email, OWNER.name)
  await r.markEmailVerified(o.id)
  await r.linkOwnerTenant(o.id, tenantId)
  if ((await r.getKyc(tenantId))?.status === 'approved') return
  if (store.region) await (await import('@controller/lib/region/tenant-region')).saveSignupRegion(tenantId, store.region)
  await r.saveKyc(tenantId, o.id, store.business)
  await r.approveKyc(tenantId, 'platform@example.com') // leaves it waiting for a payment
  await r.setTenantStatus(tenantId, 'active')
  console.log(`owner ${OWNER.email} and the business details added`)
}

/** Move the store's job on until it is done, or up to `until`. */
async function run(tenantId: string, until?: StepId) {
  const { controlPlanePool, getProvisioningJob, updateProvisioningJob } = await import('@/lib/tenant-registry')
  const { advanceProvisioningJob } = await import('@controller/lib/provisioning/steps')
  const { nodeDbHost, TENANT_DB_NAME } = await import('@controller/lib/provisioning/tenant-admin-pool')
  const db = controlPlanePool()
  // No step here uses AWS through the provider; one that tries stops the release.
  const provider = new Proxy({}, { get: (_, name) => async () => Promise.reject(new Error(`the test store has no ${String(name)}`)) }) as ProvisioningProvider
  const made = {
    computeMode: 'k8s', computeSpec: { ...PRESETS.large.spec, layout: 'services' }, endpoint: nodeDbHost(slug), dbName: TENANT_DB_NAME, bucket,
    mtlsFleet: 'refreshed', // the list of store CAs is live's edge's: never publish to it from here
  }
  await db.query(
    `INSERT INTO provisioning_jobs (tenant_id, step, created_resources, pipeline, step_started_at)
     SELECT $1, 'write_infra', $2, $3, now() WHERE NOT EXISTS (SELECT 1 FROM provisioning_jobs WHERE tenant_id = $1)`,
    [tenantId, JSON.stringify(made), JSON.stringify(PIPELINE)]
  )
  for (;;) {
    const job = (await getProvisioningJob(tenantId))!
    if (job.status === 'done' || job.step === until) return
    // A step the last release failed at gets its full time again.
    if (job.status === 'failed') await updateProvisioningJob(job.id, { status: 'pending', clearNextAttempt: true, stepStarted: true })
    const status = await advanceProvisioningJob((await getProvisioningJob(tenantId))!, provider, { rollback: false })
    const now = (await getProvisioningJob(tenantId))!
    if (status === 'failed') throw new Error(`${job.step}: ${now.last_error}`)
    if (status !== 'done' && now.step === job.step) {
      await new Promise(r => setTimeout(r, Math.max(5000, now.next_attempt_at ? new Date(now.next_attempt_at).getTime() - Date.now() : 0)))
      continue
    }
    const event = (await db.query(`SELECT status, message FROM provisioning_step_events WHERE job_id = $1 AND step = $2 ORDER BY created_at DESC LIMIT 1`, [job.id, job.step])).rows[0]
    console.log(`engine: ${job.step} ${event?.status ?? 'done'}${event?.message ? ` (${event.message})` : ''}`)
  }
}

/** The team's accounts (settings.ts TEAM): every controller owner but the made-up one. After asController. */
const team = () => (process.env.CONTROLLER_OWNER_EMAILS || '').split(',').map(e => e.trim().toLowerCase()).filter(e => e && e !== OWNER.email)

/** The platform's controller signs one owner (CONTROLLER_OWNER_EMAILS) in with the same certificate: a serial is one
 *  member's, so the team's account where there is one, else the store's owner. */
async function controllerMember(serial: string, expiresAt: Date) {
  const { ensureBootstrapUser } = await import('@/lib/controller-auth/users')
  const { normaliseCertSerial } = await import('@/lib/auth/admin-principal')
  const { query } = await import('@/lib/shared/db') // the pool controller-auth/cert-gate reads
  const email = team()[0] ?? OWNER.email
  const u = await ensureBootstrapUser(email)
  if (!u) throw new Error(`${email} is not in CONTROLLER_OWNER_EMAILS (settings.ts)`)
  const hex = normaliseCertSerial(serial)
  if (!hex) throw new Error(`owner certificate serial ${serial} is not hex`)
  const moved = await query(`UPDATE controller_certificates SET user_id = $1 WHERE serial = $2 AND user_id <> $1`, [u.id, hex])
  const added = await query(
    `INSERT INTO controller_certificates (user_id, serial, common_name, expires_at)
     SELECT $1, $2, $3, $4 WHERE NOT EXISTS (SELECT 1 FROM controller_certificates WHERE serial = $2)`,
    [u.id, hex, OWNER.email, expiresAt]
  )
  if (moved.rowCount || added.rowCount) console.log(`controller: ${email} signs in with the owner's certificate`)
}

/** The runner's made-up member has a made-up certificate of its own, so the deployed controller can be photographed:
 *  the runner's edge (infra/scripts/razer/box-shots.mjs, runnerCertHeaders) works out the same serial from the owner's. */
async function runnerCertificate(ownerSerial: string, expiresAt: Date) {
  if (!team().includes(RUNNER)) return
  const { ensureBootstrapUser } = await import('@/lib/controller-auth/users')
  const { normaliseCertSerial } = await import('@/lib/auth/admin-principal')
  const { query } = await import('@/lib/shared/db')
  const u = await ensureBootstrapUser(RUNNER)
  if (!u) throw new Error(`${RUNNER} is not in CONTROLLER_OWNER_EMAILS (settings.ts)`)
  const serial = `7e${createHash('sha256').update(`runner:${normaliseCertSerial(ownerSerial)}`).digest('hex').slice(0, 30)}`
  const added = await query(
    `INSERT INTO controller_certificates (user_id, serial, common_name, expires_at)
     SELECT $1, $2, $3, $4 WHERE NOT EXISTS (SELECT 1 FROM controller_certificates WHERE serial = $2)`,
    [u.id, serial, RUNNER, expiresAt]
  )
  if (added.rowCount) console.log(`controller: ${RUNNER} signs in with a made-up certificate`)
}

/** The team's accounts own the store too, so the owner's certificate signs them in (a super_admin's signs in anyone). */
async function teamAdmins(pool: Pool) {
  for (const email of team()) {
    const added = await pool.query(
      `WITH u AS (
         INSERT INTO users (email, first_name, last_name, is_active, user_type) VALUES ($1, 'Jeffi', 'Stores', true, 'customer')
         ON CONFLICT (email, user_type) DO UPDATE SET email = EXCLUDED.email RETURNING id)
       INSERT INTO admins (user_id, role, scopes, is_active)
       SELECT u.id, 'super_admin', o.scopes, true FROM u, admins o JOIN users ou ON ou.id = o.user_id
        WHERE lower(ou.email) = lower($2) AND o.role = 'super_admin'
       ON CONFLICT (user_id) DO NOTHING`,
      [email, OWNER.email]
    )
    if (added.rowCount) console.log(`admin: ${email} owns the store too`)
  }
}

/** The Razer runner's made-up member (settings.ts TEAM) is an approved business buyer too, for the business app's pages. */
const RUNNER = 'runner@example.com'
async function runnerBuyer(pool: Pool) {
  if (!team().includes(RUNNER)) return
  const added = await pool.query(
    `WITH u AS (
       INSERT INTO users (email, first_name, last_name, is_active, user_type) VALUES ($1, 'Test', 'Buyer', true, 'business')
       ON CONFLICT (email, user_type) DO UPDATE SET email = EXCLUDED.email RETURNING id)
     INSERT INTO business_profiles (user_id, company_name, gst_number, business_address, industry, approval_status, approved_at)
     SELECT id, 'Test Buyer Trading', '29AAAPB1234B1ZQ', '2 Test Street, Bengaluru, Karnataka 560001', 'Retail', 'approved', now() FROM u
     ON CONFLICT (user_id) DO NOTHING`,
    [RUNNER]
  )
  if (added.rowCount) console.log(`business: ${RUNNER} buys as an approved business`)
}

// A browser on an SSH tunnel has no TLS to present a certificate with, so there the box's edge, which only SSH reaches,
// adds the owner's where live's passes on the browser's. The app checks it in full.
async function ownerCertificateRoute(tenantId: string) {
  const { ensureOwnerAdmin } = await import('@controller/lib/tenancy/tenant-admin-provision')
  const r = await ensureOwnerAdmin(tenantId) // a new one once the last has run out
  if (!r.success) throw new Error(`owner certificate: ${r.error}`)
  const { withTenantAdminPool, nodeDbHost, tenantDbSecretRef, TENANT_DB_NAME } = await import('@controller/lib/provisioning/tenant-admin-pool')
  const target = { endpoint: nodeDbHost(slug), dbName: TENANT_DB_NAME, iamAuth: false, dbSecretRef: tenantDbSecretRef(slug) }
  const row = await withTenantAdminPool(target, async pool => {
    await teamAdmins(pool)
    // The store abroad takes its first orders and buyers through its own pages: any money row would lock its currency.
    if (!isAbroad(slug)) {
      await runnerBuyer(pool)
      if (team().includes(RUNNER)) await runnerOrders(pool, RUNNER)
    }
    return (await pool.query('SELECT serial_number, expires_at, p12_data, p12_password FROM admin_certificates WHERE upper(serial_number) = upper($1)', [r.serial])).rows[0]
  })
  if (!row) throw new Error(`owner certificate ${r.serial} is not in the store's database`)
  // The controller, and the edge on localhost, take one owner's certificate: the Indian store's.
  if (isAbroad(slug)) return
  await controllerMember(row.serial_number, row.expires_at)
  await runnerCertificate(row.serial_number, row.expires_at)
  if (process.env.SCHEME === 'https') return
  const pem = execFileSync('openssl', ['pkcs12', '-nokeys', '-clcerts', '-passin', 'env:P12'], { input: row.p12_data, env: { ...process.env, P12: row.p12_password } }).toString()
  const cert = new X509Certificate(pem)
  const headers = {
    'X-Forwarded-Tls-Client-Cert': cert.raw.toString('base64'),
    'X-Forwarded-Tls-Client-Cert-Info': encodeURIComponent(`Subject="CN=${OWNER.email}";SerialNumber="${BigInt(`0x${cert.serialNumber}`)}"`),
  }
  const route = { http: { middlewares: { 'pass-client-cert': { headers: { customRequestHeaders: headers } } } } }
  fs.writeFileSync(`${out}/routes/owner-cert.yml`, JSON.stringify(route), { mode: 0o600 })
}

async function main(phase?: string) {
  if (phase !== 'before' && phase !== 'after') throw new Error('before or after')
  await asController()
  const { controlPlanePool } = await import('@/lib/tenant-registry')
  const tenantId = (await controlPlanePool().query('SELECT id FROM tenants WHERE slug = $1', [slug])).rows[0]?.id
  if (!tenantId) throw new Error(`${slug} is not registered (store.ts)`)
  if (phase === 'after') return run(tenantId)
  await owner(tenantId)
  await run(tenantId, 'activate')
  await ownerCertificateRoute(tenantId)
}

main(process.argv[2])
  .then(() => process.exit(0))
  .catch(e => {
    console.error('provisioning failed:', e?.message || e)
    process.exit(1)
  })
