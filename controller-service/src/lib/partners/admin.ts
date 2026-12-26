import { controlPlanePool } from '@/lib/tenant-registry'
import type { Pool } from '@controller/lib/referrals/code'
import { partnerTerms, type PartnerTerms } from './config'
import { allocatePayout } from './commission'

// What the controller does with partner applications and payouts. Approval creates the partners row with the terms in
// force today, links the owner who already has that email, and mails the applicant (English, failure never undoes it).

export type ReviewResult = { ok: true; partnerId?: string; emailed?: boolean; already?: boolean } | { ok: false; error: string; status: number }

export interface ApprovalMail {
  (to: { email: string; name: string }, partner: { commissionPct: number; commissionMonths: number }): Promise<void>
}

const DASHBOARD_PATH = '/dashboard/partner'

async function sendApprovalMail(to: { email: string; name: string }, terms: { commissionPct: number; commissionMonths: number }): Promise<void> {
  const [{ sendDomainEmail }, { ecomOrigin }] = await Promise.all([import('@/lib/shared/ecom-emails'), import('@/lib/google-ads/ecom-presets')])
  const origin = ecomOrigin()
  await sendDomainEmail(
    { email: to.email, name: to.name },
    {
      locale: 'en',
      subject: 'You are a Jeffi Commerce partner',
      title: 'Welcome to the partner programme',
      lines: [
        `Your application was approved. You earn ${terms.commissionPct}% of what each merchant you bring pays Jeffi Commerce, for their first ${terms.commissionMonths} months from their first payment.`,
        'To get your referral link, sign in to Jeffi Commerce with this email address and open Partner in the menu. Share the link with your clients; merchants who sign up through it are yours, and you can follow their payments and your commission there.',
      ],
      cta: { href: `${origin}${DASHBOARD_PATH}`, label: 'Open your partner dashboard' },
    }
  )
}

export async function approveApplication(id: string, reviewer: string, deps: { pool?: Pool; terms?: PartnerTerms; mail?: ApprovalMail } = {}): Promise<ReviewResult> {
  const pool = deps.pool ?? controlPlanePool()
  const app = (await pool.query(`SELECT * FROM partner_applications WHERE id = $1`, [id])).rows[0]
  if (!app) return { ok: false, error: 'Application not found', status: 404 }
  const existing = (await pool.query(`SELECT id FROM partners WHERE email = $1`, [app.email])).rows[0]
  if (app.status === 'approved' && existing) return { ok: true, partnerId: existing.id, already: true }
  const terms = deps.terms ?? partnerTerms()
  const inserted = existing
    ? null
    : (
        await pool.query(
          `INSERT INTO partners (email, owner_id, application_id, partner_type, commission_pct, commission_months, approved_by)
           VALUES ($1, (SELECT id FROM owners WHERE lower(email) = $1::varchar), $2, $3, $4, $5, $6)
           ON CONFLICT (email) DO NOTHING RETURNING id`,
          [app.email, app.id, app.partner_type, terms.pct, terms.months, reviewer]
        )
      ).rows[0]
  const partnerId: string = inserted?.id ?? existing?.id
  await pool.query(`UPDATE partner_applications SET status = 'approved', reviewed_by = $2, reviewed_at = now(), updated_at = now() WHERE id = $1`, [id, reviewer])
  if (!inserted) return { ok: true, partnerId, already: true }
  let emailed = false
  try {
    await (deps.mail ?? sendApprovalMail)({ email: app.email, name: app.name }, { commissionPct: terms.pct, commissionMonths: terms.months })
    emailed = true
  } catch (e: any) {
    console.warn(`[partners] approval email not sent: ${e?.message || e}`)
  }
  return { ok: true, partnerId, emailed }
}

export async function rejectApplication(id: string, reviewer: string, pool: Pool = controlPlanePool()): Promise<ReviewResult> {
  const r = await pool.query(`UPDATE partner_applications SET status = 'rejected', reviewed_by = $2, reviewed_at = now(), updated_at = now() WHERE id = $1 AND status <> 'approved' RETURNING id`, [id, reviewer])
  return r.rows[0] ? { ok: true } : { ok: false, error: 'Application not found or already approved', status: 404 }
}

export type PayoutResult = { ok: true; payoutId: string; settled: number; coveredPaise: number; unallocatedPaise: number } | { ok: false; error: string; status: number }

/** Records a payout and marks the partner's oldest accrued commissions paid, up to the amount (none is split). */
export async function recordPayout(o: { partnerId: string; amountPaise: number; reference: string; note: string | null; paidBy: string }, pool: Pool & { connect?: () => Promise<any> } = controlPlanePool()): Promise<PayoutResult> {
  const client: Pool & { release?: () => void } = pool.connect ? await pool.connect() : pool
  try {
    if (pool.connect) await client.query('BEGIN')
    const partner = (await client.query(`SELECT id FROM partners WHERE id = $1 FOR UPDATE`, [o.partnerId])).rows[0]
    if (!partner) {
      if (pool.connect) await client.query('ROLLBACK')
      return { ok: false, error: 'Partner not found', status: 404 }
    }
    const accrued = (await client.query(`SELECT id, commission_paise FROM partner_commissions WHERE partner_id = $1 AND status = 'accrued' ORDER BY created_at, id`, [o.partnerId])).rows.map(x => ({ id: x.id as string, commissionPaise: Number(x.commission_paise) }))
    const outstanding = accrued.reduce((s, c) => s + c.commissionPaise, 0)
    if (o.amountPaise > outstanding) {
      if (pool.connect) await client.query('ROLLBACK')
      return { ok: false, error: 'The amount is more than the outstanding commission', status: 400 }
    }
    const { ids, coveredPaise } = allocatePayout(accrued, o.amountPaise)
    const payoutId = (await client.query(`INSERT INTO partner_payouts (partner_id, amount_paise, reference, note, paid_by) VALUES ($1, $2, $3, $4, $5) RETURNING id`, [o.partnerId, o.amountPaise, o.reference, o.note, o.paidBy])).rows[0].id as string
    if (ids.length) await client.query(`UPDATE partner_commissions SET status = 'paid', payout_id = $2 WHERE id = ANY($1::uuid[]) AND status = 'accrued'`, [ids, payoutId])
    if (pool.connect) await client.query('COMMIT')
    return { ok: true, payoutId, settled: ids.length, coveredPaise, unallocatedPaise: o.amountPaise - coveredPaise }
  } catch (e) {
    if (pool.connect) await client.query('ROLLBACK').catch(() => {})
    throw e
  } finally {
    client.release?.()
  }
}
