/* eslint-disable no-console */
// Set the test store up by hand, in place of live's provisioning engine: its schema and starter rows in its own
// Postgres, the jeffi_app login, and its row in the platform's registry. Uses the engine's own pieces and made-up data
// only. Safe to run again: it adds what is missing and leaves what a tester changed. Runs in the tools container.
import fs from 'node:fs'
import { createPgPool, sslFromConfig } from '@/lib/shared/pg-pool'
import { TENANT_SCOPE_KEYS } from '@/lib/auth/scopes'
import { PRESETS } from '@/lib/compute/presets'
import { ensureStoreAppRole } from '@controller/lib/provisioning/node-app-role'
import { seedTenantData } from '@controller/lib/provisioning/seed'
import { seedDefaultWarehouse } from '@controller/lib/provisioning/seed-warehouse'
import { nodeDbHost, NODE_DB_USER, TENANT_DB_NAME, tenantDbSecretRef, withTenantAdminPool } from '@controller/lib/provisioning/tenant-admin-pool'
import { buildTenantSchemaSql, buildTenantSeedSql } from '@controller/lib/tenant-migrations-schema'
import { migrationFiles } from '@controller/lib/db-files'
import path from 'node:path'

const slug = process.env.SLUG!
const ca = process.env.NODE_EXTRA_CA_CERTS!
process.env.DB_SSL_CA ||= ca // tenant-admin-pool checks the store database's certificate when it is set
const OWNER = { email: process.env.OWNER_EMAIL || 'owner@example.com', first: 'Test', last: 'Owner' }
const auth = { iamAuth: false, dbSecretRef: tenantDbSecretRef(slug) }
const target = { endpoint: nodeDbHost(slug), dbName: TENANT_DB_NAME, ...auth }

async function storeDatabase() {
  await withTenantAdminPool(target, async pool => {
    // The list of migrations is written last, so a load that stopped half way starts again from nothing.
    const table = (await pool.query(`SELECT to_regclass('public.schema_migrations') IS NOT NULL AS yes`)).rows[0].yes
    const loaded = table && (await pool.query('SELECT count(*) > 0 AS yes FROM schema_migrations')).rows[0].yes
    if (!loaded) {
      await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public')
      await pool.query(buildTenantSchemaSql())
      await pool.query(buildTenantSeedSql())
      // A new database has every migration's result already; the controller's fan-out then runs only later ones.
      await pool.query('CREATE TABLE IF NOT EXISTS schema_migrations (filename text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())')
      await pool.query('INSERT INTO schema_migrations (filename) SELECT unnest($1::text[]) ON CONFLICT DO NOTHING', [migrationFiles('tenant').map(f => path.basename(f))])
      console.log('store database: schema loaded')
    }
  })
  await ensureStoreAppRole(slug)
  const products = await withTenantAdminPool(target, async pool => Number((await pool.query('SELECT count(*) AS n FROM products')).rows[0].n))
  if (!products) {
    await seedTenantData(target.endpoint, TENANT_DB_NAME, process.env.SEED_PROFILE || 'Electronics & Gadgets', auth)
    console.log('store database: starter catalogue added')
  }
  await withTenantAdminPool(target, async pool => {
    await seedDefaultWarehouse(pool, { name: 'Test warehouse', pincode: '560001', address: '1 Test Street, Bengaluru, Karnataka', phone: '9000000000', contactName: 'Test Owner' })
    const user = await pool.query(
      `INSERT INTO users (email, first_name, last_name, is_active, user_type) VALUES ($1, $2, $3, true, 'customer')
       ON CONFLICT (email, user_type) DO UPDATE SET is_active = true RETURNING id`,
      [OWNER.email, OWNER.first, OWNER.last]
    )
    await pool.query(
      `INSERT INTO admins (user_id, role, scopes, is_active) VALUES ($1, 'super_admin', $2::jsonb, true)
       ON CONFLICT (user_id) DO UPDATE SET role = 'super_admin', scopes = $2::jsonb, is_active = true`,
      [user.rows[0].id, JSON.stringify(TENANT_SCOPE_KEYS)]
    )
  })
}

async function register() {
  const password = fs.readFileSync(process.env.PLATFORM_DB_PASSWORD_FILE!, 'utf8').trim()
  const pool = createPgPool({ host: 'platform-db', port: 5432, database: 'jeffi_stores', user: 'postgres', password, max: 1, ssl: sslFromConfig('verify', ca) })
  try {
    const plan = (await pool.query(`SELECT id FROM plans WHERE slug = 'enterprise'`)).rows[0]?.id
    if (!plan) throw new Error('the enterprise plan is not in the platform database')
    const tenant = (
      await pool.query(
        `INSERT INTO tenants (slug, display_name, plan_id, status, own_razorpay, payment_required, instance_state)
         VALUES ($1, 'Test Store', $2, 'active', true, false, 'running')
         ON CONFLICT (slug) DO UPDATE SET plan_id = EXCLUDED.plan_id, status = 'active', payment_required = false, updated_at = now() RETURNING id`,
        [slug, plan]
      )
    ).rows[0].id
    await pool.query(
      `INSERT INTO tenant_infra (tenant_id, rds_endpoint, rds_db, rds_port, rds_user, iam_auth, db_secret_ref, s3_bucket)
       VALUES ($1, $2, $3, 5432, $4, false, $5, NULL)
       ON CONFLICT (tenant_id) DO UPDATE SET rds_endpoint = EXCLUDED.rds_endpoint, rds_db = EXCLUDED.rds_db, rds_user = EXCLUDED.rds_user,
         iam_auth = false, db_secret_ref = EXCLUDED.db_secret_ref, s3_bucket = NULL, updated_at = now()`,
      [tenant, target.endpoint, TENANT_DB_NAME, NODE_DB_USER, auth.dbSecretRef]
    )
    const spec = JSON.stringify({ ...PRESETS.medium.spec, layout: 'services' })
    await pool.query(
      `INSERT INTO tenant_compute (tenant_id, preset, desired, applied, status, applied_at) VALUES ($1, 'medium', $2, $2, 'applied', now())
       ON CONFLICT (tenant_id) DO UPDATE SET desired = EXCLUDED.desired, applied = EXCLUDED.applied, status = 'applied'`,
      [tenant, spec]
    )
    console.log(`registered ${slug} on the enterprise plan; its owner signs in as ${OWNER.email}`)
  } finally {
    await pool.end()
  }
}

storeDatabase()
  .then(register)
  .then(() => process.exit(0))
  .catch(e => {
    console.error('store setup failed:', e?.message || e)
    process.exit(1)
  })
