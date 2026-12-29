import 'server-only'
import { controlPlanePool } from '@/lib/tenant-registry'
import { NOT_PLATFORM } from '@controller/lib/overviews/ecom-platform'
import { withTenantAdminPool } from '@controller/lib/provisioning/tenant-admin-pool'

// Every new store starts with samples, so "live" says nothing yet: it counts from the first product of its own. We look
// into the databases of live stores until each has one, and keep only the moment (tenants.own_products_at).

const BATCH = 40
const AT_ONCE = 4

/** Longest not looked at first. */
const TO_LOOK = `
  SELECT t.id::text AS id, t.products_seen_at, i.rds_endpoint AS endpoint, i.rds_port AS port, i.rds_db AS db, i.iam_auth, i.db_secret_ref
    FROM tenants t JOIN tenant_infra i ON i.tenant_id = t.id
   WHERE ${NOT_PLATFORM} AND 'store' = ANY(t.service_types) AND t.status = 'active' AND t.own_products_at IS NULL AND i.rds_endpoint IS NOT NULL
   ORDER BY t.products_seen_at NULLS FIRST LIMIT ${BATCH}`

// A sample's SKU is made of its own name (provisioning/seed.ts skuFrom); one the shop renamed or gave another SKU is its own.
export const OWN_PRODUCT = `
  SELECT MIN(p.created_at) AS at FROM products p
   WHERE p.is_active AND (p.sku IS NULL OR p.sku !~ ('^' || COALESCE(NULLIF(upper(left(regexp_replace(p.name, '[^A-Za-z0-9]+', '', 'g'), 6)), ''), 'ITEM') || '-[0-9]{3,}$'))`

interface Store {
  id: string
  products_seen_at: Date | null
  endpoint: string
  port: number | null
  db: string | null
  iam_auth: boolean | null
  db_secret_ref: string | null
}

async function look(s: Store): Promise<boolean> {
  const at: Date | null = await withTenantAdminPool({ endpoint: s.endpoint, port: s.port, dbName: s.db, iamAuth: s.iam_auth, dbSecretRef: s.db_secret_ref }, async pool => (await pool.query(OWN_PRODUCT)).rows[0]?.at ?? null)
  // An older product became its own since the last look (a sample renamed): that is when it began to count.
  await controlPlanePool().query(
    `UPDATE tenants SET products_seen_at = now(), own_products_at = CASE WHEN $2::timestamptz IS NOT NULL THEN GREATEST($2::timestamptz, products_seen_at) END WHERE id = $1 AND own_products_at IS NULL`,
    [s.id, at]
  )
  return !!at
}

export async function lookForOwnProducts(): Promise<{ looked: number; found: number; failed: number }> {
  const out = { looked: 0, found: 0, failed: 0 }
  const queue: Store[] = (await controlPlanePool().query(TO_LOOK)).rows
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      for (let s = queue.shift(); s; s = queue.shift()) {
        try {
          if (await look(s)) out.found++
          out.looked++
        } catch (e) {
          out.failed++
          console.warn(`[new-stores] store ${s.id} could not be looked at:`, (e as Error)?.message)
        }
      }
    })
  )
  return out
}
