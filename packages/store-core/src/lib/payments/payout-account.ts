// A store's payout account: the Razorpay Route linked account (acc_…) its takings are transferred to.

interface Db { query(sql: string, params?: unknown[]): Promise<{ rows: any[] }> }

// A bank row pinned to the store comes first, read by the store itself (a merge pins the merged person's bank to the
// business it brings along); such a store then takes its own account, and its owner's row last. Every other store keeps
// the order it always had: its owner's row pinned to no store, then its own account.
const ACCOUNT_SQL = `COALESCE(
  (SELECT b.linked_account_id FROM tenant_bank_accounts b WHERE b.tenant_id = t.id AND b.linked_account_id IS NOT NULL ORDER BY b.created_at DESC LIMIT 1),
  CASE WHEN EXISTS (SELECT 1 FROM tenant_bank_accounts p WHERE p.tenant_id = t.id) THEN t.razorpay_linked_account_id END,
  (SELECT b.linked_account_id FROM tenant_bank_accounts b JOIN owner_tenants ot ON ot.owner_id = b.owner_id
    WHERE ot.tenant_id = t.id AND b.tenant_id IS NULL AND b.linked_account_id IS NOT NULL ORDER BY b.created_at DESC LIMIT 1),
  t.razorpay_linked_account_id)`

/** The store's payout account, null when it has none. `db` may be a transaction's client. */
export async function payoutAccount(db: Db, tenantId: string): Promise<string | null> {
  const r = await db.query(`SELECT ${ACCOUNT_SQL} AS linked_account_id FROM tenants t WHERE t.id = $1`, [tenantId])
  return r.rows[0]?.linked_account_id || null
}

/** payoutAccount of each store, by id. */
export async function payoutAccounts(db: Db, tenantIds: readonly string[]): Promise<Map<string, string | null>> {
  if (!tenantIds.length) return new Map()
  const r = await db.query(`SELECT t.id::text AS id, ${ACCOUNT_SQL} AS linked_account_id FROM tenants t WHERE t.id = ANY($1::uuid[])`, [tenantIds])
  return new Map(r.rows.map((x: { id: string; linked_account_id: string | null }) => [x.id, x.linked_account_id || null]))
}
