import { controlPlanePool } from '@/lib/tenant-registry'
import type { Pool } from '@controller/lib/referrals/code'
import { maskName } from '@controller/lib/referrals/queries'
import { monthsLeft } from './commission'

// Read models for a partner's own console page (merchant names masked here) and for the controller (full details).

export interface PartnerRow {
  id: string
  email: string
  ownerId: string | null
  partnerType: string
  commissionPct: number
  commissionMonths: number
  status: string
  createdAt: string
}

const toPartner = (x: any): PartnerRow => ({
  id: x.id,
  email: x.email,
  ownerId: x.owner_id ?? null,
  partnerType: x.partner_type,
  commissionPct: Number(x.commission_pct),
  commissionMonths: Number(x.commission_months),
  status: x.status,
  createdAt: new Date(x.created_at).toISOString(),
})

/** The partner this signed-in owner is, or null (also null before the release's schema reaches the database). */
export async function partnerForOwner(ownerId: string, pool: Pool = controlPlanePool()): Promise<PartnerRow | null> {
  try {
    const r = await pool.query(`SELECT * FROM partners WHERE owner_id = $1`, [ownerId])
    return r.rows[0] ? toPartner(r.rows[0]) : null
  } catch {
    return null
  }
}

export interface Totals {
  accruedPaise: number
  paidPaise: number
  outstandingPaise: number
}

const totalsOf = (x: any): Totals => {
  const accrued = Number(x?.accrued ?? 0)
  const paid = Number(x?.paid ?? 0)
  return { accruedPaise: accrued, paidPaise: paid, outstandingPaise: accrued - paid }
}

const TOTALS_SQL = `SELECT COALESCE(sum(commission_paise) FILTER (WHERE status <> 'void'), 0) AS accrued,
                           COALESCE(sum(commission_paise) FILTER (WHERE status = 'paid'), 0) AS paid
                      FROM partner_commissions WHERE partner_id = $1`

export interface PartnerMerchantRow {
  label: string
  signedUpAt: string
  firstPaidAt: string | null
  monthsLeft: number | null
}

export interface PartnerPayoutRow {
  id: string
  amountPaise: number
  reference: string
  paidAt: string
}

export interface PartnerDashboard {
  partner: PartnerRow
  totals: Totals
  merchants: PartnerMerchantRow[]
  payouts: PartnerPayoutRow[]
}

export async function partnerDashboard(partner: PartnerRow, pool: Pool = controlPlanePool(), now: Date = new Date()): Promise<PartnerDashboard> {
  const [totals, merchants, payouts] = await Promise.all([
    pool.query(TOTALS_SQL, [partner.id]),
    pool.query(
      `SELECT r.created_at, o.name, o.email,
              (SELECT min(c.charged_at) FROM owner_tenants ot JOIN billing_charges c ON c.tenant_id = ot.tenant_id
                WHERE ot.owner_id = r.referred_owner_id AND ot.role = 'owner' AND c.amount_paise > 0) AS first_paid_at
         FROM owner_referrals r JOIN owners o ON o.id = r.referred_owner_id
        WHERE r.referrer_owner_id = $1 AND r.status <> 'void'
        ORDER BY r.created_at DESC LIMIT 500`,
      [partner.ownerId]
    ),
    pool.query(`SELECT id, amount_paise, reference, paid_at FROM partner_payouts WHERE partner_id = $1 ORDER BY paid_at DESC LIMIT 100`, [partner.id]),
  ])
  return {
    partner,
    totals: totalsOf(totals.rows[0]),
    merchants: merchants.rows.map(x => {
      const first = x.first_paid_at ? new Date(x.first_paid_at) : null
      return { label: maskName(x.name, x.email), signedUpAt: new Date(x.created_at).toISOString(), firstPaidAt: first ? first.toISOString() : null, monthsLeft: monthsLeft(first, partner.commissionMonths, now) }
    }),
    payouts: payouts.rows.map(x => ({ id: x.id, amountPaise: Number(x.amount_paise), reference: x.reference, paidAt: new Date(x.paid_at).toISOString() })),
  }
}

export interface ApplicationRow {
  id: string
  name: string
  email: string
  phone: string
  firm: string
  partnerType: string
  city: string
  state: string
  clientCount: number
  website: string | null
  message: string | null
  status: string
  reviewedBy: string | null
  reviewedAt: string | null
  createdAt: string
}

export interface AdminPartnerRow extends PartnerRow, Totals {
  firm: string | null
  name: string | null
  merchants: number
}

export interface AdminPartnersView {
  applications: ApplicationRow[]
  partners: AdminPartnerRow[]
}

const iso = (d: any) => (d ? new Date(d).toISOString() : null)

export async function adminPartnersView(pool: Pool = controlPlanePool()): Promise<AdminPartnersView> {
  const [apps, partners] = await Promise.all([
    pool.query(`SELECT * FROM partner_applications ORDER BY (status = 'pending') DESC, created_at DESC LIMIT 500`),
    pool.query(
      `SELECT p.*, a.firm, a.name,
              COALESCE(c.accrued, 0) AS accrued, COALESCE(c.paid, 0) AS paid,
              (SELECT count(*) FROM owner_referrals r WHERE r.referrer_owner_id = p.owner_id AND r.status <> 'void') AS merchants
         FROM partners p LEFT JOIN partner_applications a ON a.id = p.application_id
         LEFT JOIN (SELECT partner_id, sum(commission_paise) FILTER (WHERE status <> 'void') AS accrued, sum(commission_paise) FILTER (WHERE status = 'paid') AS paid
                      FROM partner_commissions GROUP BY partner_id) c ON c.partner_id = p.id
        ORDER BY p.created_at DESC LIMIT 500`
    ),
  ])
  return {
    applications: apps.rows.map(x => ({
      id: x.id, name: x.name, email: x.email, phone: x.phone, firm: x.firm, partnerType: x.partner_type, city: x.city, state: x.state,
      clientCount: Number(x.client_count), website: x.website ?? null, message: x.message ?? null, status: x.status,
      reviewedBy: x.reviewed_by ?? null, reviewedAt: iso(x.reviewed_at), createdAt: iso(x.created_at)!,
    })),
    partners: partners.rows.map(x => ({ ...toPartner(x), ...totalsOf(x), firm: x.firm ?? null, name: x.name ?? null, merchants: Number(x.merchants ?? 0) })),
  }
}
