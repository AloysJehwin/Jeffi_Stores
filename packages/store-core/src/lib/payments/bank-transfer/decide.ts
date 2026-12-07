import 'server-only'
import { queryOne } from '@/lib/shared/db'
import { markOrderPaid, type CaptureGateway, type PaidOrderRecord, type Store } from '@/lib/payments/capture'
import { recordCapturedPayment } from '@/lib/payments/route-settlement'
import { isCentralAccount } from '@/lib/payments/account-kind'
import { afterProcessing } from '@/lib/orders/placement'
import { sendPaymentStatusUpdate } from '@/lib/email'
import { BankProofError, claimProof, getProof, releaseProof, type BankProof } from './proofs'

type Order = PaidOrderRecord & { status: string; payment_status: string; customer_email: string | null; customer_name: string | null }

/** The money is already in the store's bank account: it is booked as the store's own, with no commission or transfer. */
function gatewayFor(proof: BankProof, adminId: string | null): CaptureGateway {
  return {
    gateway: 'bank_transfer',
    method: 'bank_transfer',
    gatewayResponse: { utr: proof.utr, proof_id: proof.id, paid_on: proof.paid_on, ...(adminId ? { decided_by: adminId } : {}) },
    label: 'Bank transfer',
    book: async p => {
      if (!p.store || isCentralAccount(p.store.tenantId)) return
      await recordCapturedPayment({
        tenantId: p.store.tenantId,
        tenantSlug: p.store.slug ?? '',
        orderRef: p.orderRef,
        orderId: p.orderId,
        paymentId: p.paymentId,
        grossInr: p.totalAmountInr,
        collectedOn: 'own',
        gateway: 'bank_transfer',
      })
    },
  }
}

async function payOrder(order: Order, proof: BankProof, adminId: string | null, store: Store): Promise<void> {
  const gw = gatewayFor(proof, adminId)
  // transaction_id is unique: a UTR quoted for an earlier order is told apart by the proof.
  const taken = await queryOne(`SELECT 1 FROM payments WHERE transaction_id = $1 AND order_id IS DISTINCT FROM $2`, [proof.utr, order.order_id])
  await markOrderPaid({
    record: order,
    paymentId: taken ? `${proof.utr}-${proof.id.slice(0, 8)}` : proof.utr,
    gatewayResponse: gw.gatewayResponse!,
    store,
    gw,
    insertIfMissing: true,
    announced: true,
  })
  // Already in processing before the money was confirmed: its shipment was held back until now.
  if (order.status === 'processing') await afterProcessing(order.order_id)
}

/** Approve marks the order paid the way UPI settlement does; reject keeps it unpaid so the customer can send a new proof. */
export async function decideBankProof(
  proofId: string,
  action: 'approve' | 'reject',
  opts: { adminId: string | null; reason?: string | null; store: Store }
): Promise<BankProof> {
  const proof = await getProof(proofId)
  if (!proof) throw new BankProofError('proofNotFound', 404)
  if (proof.status !== 'pending') throw new BankProofError('decided', 409)
  const reason = opts.reason?.trim().slice(0, 500) || null
  if (action === 'reject' && !reason) throw new BankProofError('reason', 400)
  const order = await queryOne<Order>(
    `SELECT id AS order_id, order_number, total_amount, status, payment_status, customer_email, customer_name, user_id, gclid, gbraid, wbraid
       FROM orders WHERE id = $1`,
    [proof.order_id]
  )
  if (!order) throw new BankProofError('orderNotFound', 404)
  if (action === 'approve' && order.status === 'cancelled') throw new BankProofError('cancelled', 409)
  if (action === 'approve' && order.payment_status === 'refunded') throw new BankProofError('alreadyPaid', 409)

  const claimed = await claimProof(proof.id, action === 'approve' ? 'approved' : 'rejected', opts.adminId, action === 'reject' ? reason : null)
  if (!claimed) throw new BankProofError('decided', 409)
  if (action === 'reject') {
    if (order.customer_email) {
      sendPaymentStatusUpdate(order.customer_email, order.customer_name || '', order.order_number, order.order_id, 'proof_rejected', Number(order.total_amount), reason!).catch(() => {})
    }
    return claimed
  }
  try {
    if (order.payment_status !== 'paid') await payOrder(order, claimed, opts.adminId, opts.store)
  } catch (err) {
    await releaseProof(claimed.id).catch(() => {})
    throw err
  }
  return claimed
}
