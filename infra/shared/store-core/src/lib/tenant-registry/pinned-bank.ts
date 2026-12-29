import { controlPlanePool } from './shared'
import type { getOwnerBankWithRoute, saveBankVerification } from './owners'

// A bank row pinned to a store: a merge pins the merged customer's bank to the business it brought along
// (controller lib/customers/merge), and that store's takings keep going there (lib/payments/payout-account). The
// payouts page shows and corrects that row for its store; every other store keeps its owner's row.

type BankWithRoute = NonNullable<Awaited<ReturnType<typeof getOwnerBankWithRoute>>>
type BankFields = Omit<Parameters<typeof saveBankVerification>[0], 'ownerId'>

// The latest row pinned to the store, as the payout rule reads it.
const PINNED = `SELECT id FROM tenant_bank_accounts WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT 1`

/** The row pinned to the store, with the account it settles to (its own, else the store's; never the owner's, whose
 *  other stores a correction must not reach); null when none is pinned. */
export async function getPinnedBankWithRoute(tenantId: string): Promise<BankWithRoute | null> {
  const r = await controlPlanePool().query(
    `SELECT b.account_number, b.ifsc, b.holder_name, b.verified_name, b.upi_id, b.verification_status, b.verification_ref,
            COALESCE(b.linked_account_id, t.razorpay_linked_account_id) AS linked_account_id, t.slug AS tenant_slug
       FROM tenant_bank_accounts b JOIN tenants t ON t.id = b.tenant_id
      WHERE b.id = (${PINNED})`,
    [tenantId]
  )
  const row = r.rows[0]
  if (!row) return null
  return {
    accountNumber: row.account_number ?? null,
    ifsc: row.ifsc ?? null,
    holderName: row.holder_name ?? null,
    verifiedName: row.verified_name ?? null,
    verificationStatus: row.verification_status ?? null,
    verificationRef: row.verification_ref ?? null,
    linkedAccountId: row.linked_account_id ?? null,
    tenantSlug: row.tenant_slug ?? null,
    upiId: row.upi_id ?? null,
  }
}

/** New details on the store's pinned row, as saveBankVerification writes an owner's; false when none is pinned. */
export async function savePinnedBank(tenantId: string, args: BankFields): Promise<boolean> {
  const r = await controlPlanePool().query(
    `UPDATE tenant_bank_accounts SET account_number = $2, ifsc = $3, holder_name = $4, upi_id = $5, verification_status = $6,
            verification_ref = COALESCE($7, verification_ref), verified_name = COALESCE($8, verified_name), updated_at = now()
      WHERE id = (${PINNED})`,
    [tenantId, args.accountNumber || null, args.ifsc || null, args.holderName || null, args.upiId || null, args.status, args.ref || null, args.verifiedName || null]
  )
  return (r.rowCount ?? 0) > 0
}

/** The UPI ID on the store's pinned row; null clears it. False when none is pinned. */
export async function setPinnedUpiId(tenantId: string, upiId: string | null): Promise<boolean> {
  const r = await controlPlanePool().query(`UPDATE tenant_bank_accounts SET upi_id = $2, updated_at = now() WHERE id = (${PINNED})`, [tenantId, upiId])
  return (r.rowCount ?? 0) > 0
}
