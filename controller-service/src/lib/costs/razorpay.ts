import { getCentralRazorpay } from '@/lib/payments/razorpay'
import { PAID_DESIGNS_SQL } from '@controller/lib/site-studio/paid-designs'
import type { CostFetcher, CostRow } from './types'

interface Payment { id: string; tenantId: string | null; day: string; service: string }

const CONCURRENCY = 4

const isMissing = (e: unknown) => {
  const err = e as { statusCode?: number; error?: { code?: string; description?: string } }
  return err?.statusCode === 404 || (err?.error?.code === 'BAD_REQUEST_ERROR' && /does not exist/i.test(err.error.description ?? ''))
}

export const razorpayFetcher: CostFetcher = {
  source: 'razorpay',
  label: 'Razorpay',
  covers: 'Gateway fees on subscription charges, wallet top-ups and site designs',
  status() {
    // A sync with no central account set fails with a clear error.
    return {
      configured: true,
      missing: [],
      notes: ['Fees come from each payment on the central account (fee includes GST).'],
      setup: ['Add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET to the platform secrets (controller › Central providers tests them).'],
    }
  },
  async fetch(range, ctx) {
    const instance = await getCentralRazorpay()
    const [charges, topups, designs] = await Promise.all([
      ctx.pool.query(
        `SELECT razorpay_payment_id AS id, tenant_id, (charged_at AT TIME ZONE 'UTC')::date::text AS day FROM billing_charges
         WHERE charged_at >= ($1::date)::timestamp AT TIME ZONE 'UTC' AND charged_at < (($2::date) + 1)::timestamp AT TIME ZONE 'UTC'`,
        [range.from, range.to],
      ),
      ctx.pool.query(
        `SELECT external_ref AS id, tenant_id, (occurred_at AT TIME ZONE 'UTC')::date::text AS day FROM wallet_ledger
         WHERE entry_type = 'recharge' AND external_ref LIKE 'pay\\_%'
           AND occurred_at >= ($1::date)::timestamp AT TIME ZONE 'UTC' AND occurred_at < (($2::date) + 1)::timestamp AT TIME ZONE 'UTC'`,
        [range.from, range.to],
      ),
      // Designs paid for in Your site: the store may not exist yet.
      ctx.pool.query(
        `SELECT d.payment_id AS id, d.tenant_id, (d.at AT TIME ZONE 'UTC')::date::text AS day FROM (${PAID_DESIGNS_SQL}) d
         WHERE d.at >= ($1::date)::timestamp AT TIME ZONE 'UTC' AND d.at < (($2::date) + 1)::timestamp AT TIME ZONE 'UTC'`,
        [range.from, range.to],
      ),
    ])
    const payments: Payment[] = [
      ...charges.rows.map(r => ({ id: String(r.id), tenantId: String(r.tenant_id), day: String(r.day), service: 'Subscription charge fee' })),
      ...topups.rows.map(r => ({ id: String(r.id), tenantId: String(r.tenant_id), day: String(r.day), service: 'Wallet top-up fee' })),
      ...designs.rows.map(r => ({ id: String(r.id), tenantId: r.tenant_id == null ? null : String(r.tenant_id), day: String(r.day), service: 'Site design fee' })),
    ]
    const out: CostRow[] = []
    let next = 0
    const worker = async () => {
      while (next < payments.length) {
        const p = payments[next++]
        let pay: { fee?: number; tax?: number }
        try {
          pay = await instance.payments.fetch(p.id)
        } catch (e) {
          if (isMissing(e)) continue
          throw e
        }
        const fee = Number(pay.fee ?? 0)
        if (!fee) continue
        out.push({
          provider: 'razorpay',
          service: p.service,
          category: 'fees',
          tenantId: p.tenantId,
          day: p.day,
          amount: fee / 100,
          currency: 'INR',
          ref: p.id,
          note: `GST Rs ${Number(pay.tax ?? 0) / 100}`,
        })
      }
    }
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, payments.length) }, worker))
    return out
  },
}
