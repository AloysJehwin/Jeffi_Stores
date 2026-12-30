import { controlPlanePool } from '@/lib/tenant-registry'
import { setWalletRate } from '@/lib/payments/wallet'

// A store abroad pays one version of its country's prices (tenant_price_sets). A checkout notes the version it was
// priced at and its first payment fixes it: an order or a subscription never paid fixes nothing. From then on the
// wallet is shown at the fixed version's rate.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Fixes the noted version unless one is fixed already, and shows the wallet at the fixed one. Returns its id. */
export async function holdPriceVersion(tenantId: string, setId: string): Promise<string | null> {
  if (!UUID.test(setId)) return null
  const pool = controlPlanePool()
  await pool.query(
    `INSERT INTO tenant_price_sets (tenant_id, set_id) SELECT $1, id FROM country_price_sets WHERE id = $2 AND confirmed_at IS NOT NULL
     ON CONFLICT (tenant_id) DO NOTHING`,
    [tenantId, setId]
  )
  const { rows } = await pool.query(
    `SELECT s.id::text AS id, s.currency, s.fx_per_inr::float8 AS rate, s.factor::float8 AS factor
       FROM tenant_price_sets t JOIN country_price_sets s ON s.id = t.set_id WHERE t.tenant_id = $1`,
    [tenantId]
  )
  const s = rows[0]
  if (!s) return null
  const w = await setWalletRate(tenantId, { currency: String(s.currency).trim(), perInr: Number(s.rate) * Number(s.factor), setId: String(s.id) }, { first: true })
  if (!w.ok) throw new Error(w.error)
  return String(s.id)
}
