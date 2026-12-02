import { getCentralRazorpay } from '@/lib/payments/razorpay'
import type { CostFetcher, CostRow } from './types'

interface Payment { id: string; tenantId: string; day: string; service: string }

const CONCURRENCY = 4

const isMissing = (e: unknown) => {
  const err = e as { statusCode?: number; error?: { code?: string; description?: string } }
  return err?.statusCode === 404 || (err?.error?.code === 'BAD_REQUEST_ERROR' && /does not exist/i.test(err.error.description ?? ''))
}

export const razorpayFetcher: CostFetcher = {
  source: 'razorpay',
  label: 'Razorpay',
  covers: 'Gateway fees on subscription charges and wallet top-ups',
  status() {
    // The central account may be saved in the controller (async to read), so this can't tell: a sync with none set fails with a clear error.
    return {
      configured: true,
      missing: [],
      notes: ['Fees come from each payment on the central account (fee includes GST).'],
      setup: ['Set the central Razorpay account in the controller, under Central providers.'],
    }
  },
  async fetch(range, ctx) {
    const instance = await getCentralRazorpay()
    const [charges, topups] = await Promise.all([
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
    ])
    const payments: Payment[] = [
      ...charges.rows.map(r => ({ id: String(r.id), tenantId: String(r.tenant_id), day: String(r.day), service: 'Subscription charge fee' })),
      ...topups.rows.map(r => ({ id: String(r.id), tenantId: String(r.tenant_id), day: String(r.day), service: 'Wallet top-up fee' })),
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
