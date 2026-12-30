/* eslint-disable no-console */
// A test store's (SLUG's) database and its row in the platform's registry, where live's provisioning engine would start a
// server for them: schema, starter rows and the jeffi_app login in its own Postgres. Uses the engine's own pieces and
// made-up data only; provision.ts then runs the engine's other steps. Safe to run again: it adds what is missing and
// leaves what a tester changed. Runs in the tools container.
import fs from 'node:fs'
import { createPgPool, sslFromConfig } from '@/lib/shared/pg-pool'
import { PRESETS } from '@/lib/compute/presets'
import { ensureStoreAppRole } from '@controller/lib/provisioning/node-app-role'
import { seedTenantData } from '@controller/lib/provisioning/seed'
import { seedDefaultWarehouse } from '@controller/lib/provisioning/seed-warehouse'
import { nodeDbHost, NODE_DB_USER, TENANT_DB_NAME, tenantDbSecretRef, withTenantAdminPool } from '@controller/lib/provisioning/tenant-admin-pool'
import { buildTenantSchemaSql, buildTenantSeedSql } from '@controller/lib/tenant-migrations-schema'
import { migrationFiles } from '@controller/lib/db-files'
import { DEFAULT_CURRENCY } from '@jeffi/i18n'
import path from 'node:path'
import { testStore } from './stores'

const slug = process.env.SLUG!
const store = testStore(slug)
const ca = process.env.NODE_EXTRA_CA_CERTS!
process.env.DB_SSL_CA ||= ca // tenant-admin-pool checks the store database's certificate when it is set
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
    await seedTenantData(target.endpoint, TENANT_DB_NAME, store.business.product_categories!, store.region?.currency ?? DEFAULT_CURRENCY, auth)
    console.log('store database: starter catalogue added')
  }
  await withTenantAdminPool(target, async pool => {
    await seedDefaultWarehouse(pool, store.warehouse)
    // Copied into its settings once; the address is the one thing in them a move changes.
    await pool.query(`UPDATE site_settings SET value = $1 WHERE key = 'business_web' AND value LIKE $2`, [`${slug}.${process.env.ROOT_DOMAIN}`, `${slug}.%`])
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
         VALUES ($1, $3, $2, 'active', true, false, 'running')
         ON CONFLICT (slug) DO UPDATE SET plan_id = EXCLUDED.plan_id, status = 'active', payment_required = false, updated_at = now() RETURNING id`,
        [slug, plan, store.name]
      )
    ).rows[0].id
    await pool.query(
      `INSERT INTO tenant_infra (tenant_id, rds_endpoint, rds_db, rds_port, rds_user, iam_auth, db_secret_ref, s3_bucket)
       VALUES ($1, $2, $3, 5432, $4, false, $5, $6)
       ON CONFLICT (tenant_id) DO UPDATE SET rds_endpoint = EXCLUDED.rds_endpoint, rds_db = EXCLUDED.rds_db, rds_user = EXCLUDED.rds_user,
         iam_auth = false, db_secret_ref = EXCLUDED.db_secret_ref, s3_bucket = EXCLUDED.s3_bucket, updated_at = now()`,
      [tenant, target.endpoint, TENANT_DB_NAME, NODE_DB_USER, auth.dbSecretRef, process.env.MEDIA_BUCKET]
    )
    const spec = JSON.stringify({ ...PRESETS.large.spec, layout: 'services' })
    await pool.query(
      `INSERT INTO tenant_compute (tenant_id, preset, desired, applied, status, applied_at) VALUES ($1, 'large', $2, $2, 'applied', now())
       ON CONFLICT (tenant_id) DO UPDATE SET preset = EXCLUDED.preset, desired = EXCLUDED.desired, applied = EXCLUDED.applied, status = 'applied'`,
      [tenant, spec]
    )
    console.log(`registered ${slug} on the enterprise plan`)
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
