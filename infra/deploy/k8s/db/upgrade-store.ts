// The stores' half of upgrade-check.sh: one store's database through the fan-out's own code, twice as in two releases.
// Usage: DATABASE_URL=postgresql://... npx tsx infra/deploy/k8s/db/upgrade-store.ts
import pg from 'pg'
import { applyMigrationFiles, applySchemaToTenant } from '@controller/lib/tenant-migrations'
import { buildTenantSchemaSql, desiredTableColumns } from '@controller/lib/tenant-migrations-schema'

async function main() {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1 })
  const sql = buildTenantSchemaSql()
  await applySchemaToTenant(pool, sql, desiredTableColumns())
  const applied = await applyMigrationFiles(pool)
  await applySchemaToTenant(pool, sql, desiredTableColumns())
  if (await applyMigrationFiles(pool)) throw new Error('a migration is not on record after it ran')
  console.log(`The tenant schema and ${applied} migration(s) applied`)
  await pool.end()
}

main().catch(err => {
  console.error(err)
  process.exit(1)
})
