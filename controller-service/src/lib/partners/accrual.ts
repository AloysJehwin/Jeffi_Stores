import { controlPlanePool } from '@/lib/tenant-registry'
import { RUPEE, exportValue } from '@jeffi/pricing'
import type { Pool } from '@controller/lib/referrals/code'
import { commissionFor } from './commission'

// Books the partner commission for one paid charge (billing/webhook.ts queuePartnerCommission, fire and forget).
// The charged workspace's owner (role 'owner') is looked up in owner_referrals; when their referrer is an active
// partner and the charge is inside commission_months of the owner's first paid charge, one partner_commissions row
// is inserted (ON CONFLICT (charge_id) DO NOTHING, so a replayed webhook books nothing twice).
// Refunds: a charge refunded later is NOT adjusted here; void its commission by hand (partner_commissions.status = 'void').
// amountPaise is in rupee paise at the bill's rate; a refund already on a charge abroad is converted at that rate too.

export async function accruePartnerCommission(tenantId: string, chargeId: string, amountPaise: number, pool: Pool = controlPlanePool()): Promise<number> {
  const merchants = (
    await pool.query(
      `SELECT ot.owner_id, p.id AS partner_id, p.status, p.commission_pct, p.commission_months
         FROM owner_tenants ot
         JOIN owner_referrals r ON r.referred_owner_id = ot.owner_id AND r.status <> 'void'
         JOIN partners p ON p.owner_id = r.referrer_owner_id
        WHERE ot.tenant_id = $1 AND ot.role = 'owner' AND p.status = 'active' AND r.referrer_owner_id <> ot.owner_id`,
      [tenantId]
    )
  ).rows
  if (!merchants.length) return 0
  const charge = (await pool.query(`SELECT refunded_paise, currency, inr_rate, charged_at FROM billing_charges WHERE id = $1`, [chargeId])).rows[0]
  if (!charge) return 0
  let booked = 0
  for (const m of merchants) {
    const first = (
      await pool.query(
        `SELECT min(c.charged_at) AS at FROM owner_tenants ot JOIN billing_charges c ON c.tenant_id = ot.tenant_id
          WHERE ot.owner_id = $1 AND ot.role = 'owner' AND c.amount_paise > 0`,
        [m.owner_id]
      )
    ).rows[0]?.at
    if (!first) continue
    const c = commissionFor({
      chargePaise: amountPaise,
      refundedPaise: Math.round(exportValue(Number(charge.refunded_paise ?? 0), charge.currency ?? RUPEE, Number(charge.inr_rate ?? 1)).inr * 100),
      chargedAt: new Date(charge.charged_at),
      firstChargeAt: new Date(first),
      partner: { status: m.status, commissionPct: Number(m.commission_pct), commissionMonths: Number(m.commission_months) },
    })
    if (!c) continue
    const r = await pool.query(
      `INSERT INTO partner_commissions (partner_id, charge_id, merchant_owner_id, tenant_id, charge_paise, commission_paise)
       VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (charge_id) DO NOTHING`,
      [m.partner_id, chargeId, m.owner_id, tenantId, c.netPaise, c.commissionPaise]
    )
    booked += r.rowCount ?? 0
  }
  return booked
}
