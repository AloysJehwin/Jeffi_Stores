import 'server-only'
import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { z } from 'zod'
import { ownOrderSql } from '@jeffi/api-contracts'
import { queryOne, resolveRequestTenant } from '@/lib/shared/db'
import { readForm } from '@/lib/shared/form-file'
import { parseBody } from '@/lib/shared/validate'
import { presignObjectGet } from '@/lib/shared/s3'
import { orderStaffConfirm } from './access'
import { decideBankProof } from './decide'
import { BankProofError, latestProof, listProofs, PROOF_STATUSES, type ProofStatus } from './proofs'
import { placeRazorpayBankOrder } from './razorpay'
import { getFeatureFlags } from '@/lib/catalog/site-controls'
import { getBankDetails } from './settings'
import { MAX_PROOF_BYTES, MAX_PROOF_FILES, paidAmount, submitBankProof } from './submit'

/** HTTP handlers for bank transfer proofs. Each service's route authenticates and passes who is asking. */

const isUuid = (v: string | null | undefined): v is string => !!v && z.string().uuid().safeParse(v).success

async function refused(namespace: 'checkout' | 'admin.commerce', prefix: string, e: unknown): Promise<NextResponse> {
  const t = await getTranslations(namespace)
  const known = e instanceof BankProofError
  if (!known) console.error('[bank-transfer]', e)
  // i18n-keys: checkout.bankTransfer.errors.*, admin.commerce.financial.bankProofs.errors.*
  return NextResponse.json({ error: t(`${prefix}.${known ? e.code : 'failed'}`), code: known ? e.code : 'failed' }, { status: known ? e.status : 500 })
}
const customerRefusal = (e: unknown) => refused('checkout', 'bankTransfer.errors', e)
const adminRefusal = (e: unknown) => refused('admin.commerce', 'financial.bankProofs.errors', e)

/** GET: what the customer needs to transfer, and where their proof stands. */
export async function handleBankTransferGet(orderId: string, userId: string, portal = false): Promise<NextResponse> {
  try {
    if (!isUuid(orderId)) throw new BankProofError('orderNotFound', 404)
    const order = await queryOne<{ order_number: string; total_amount: string; payment_mode: string | null; payment_status: string; status: string }>(
      `SELECT order_number, total_amount, payment_mode, payment_status, status FROM orders WHERE id = $1 AND ${ownOrderSql('orders', '$2', portal)}`,
      [orderId, userId]
    )
    if (!order) throw new BankProofError('orderNotFound', 404)
    // A transfer made through Razorpay needs no proof: only the order and its status are shown.
    const razorpay = order.payment_mode !== 'bank_transfer'
    if (razorpay && !(await queryOne(`SELECT 1 FROM payments WHERE order_id = $1 AND payment_gateway = 'razorpay' AND payment_method = 'bank_transfer' LIMIT 1`, [orderId]))) {
      throw new BankProofError('notBankTransfer', 409)
    }
    const [bank, proof] = razorpay ? [null, null] : await Promise.all([getBankDetails(), latestProof(orderId)])
    const open = order.payment_status !== 'paid' && order.payment_status !== 'refunded' && order.status !== 'cancelled'
    return NextResponse.json(
      {
        ...(razorpay && { via: 'razorpay' }),
        order: { id: orderId, number: order.order_number, total: Number(order.total_amount), status: order.status, paymentStatus: order.payment_status },
        bank: open ? bank : null,
        proof: proof
          ? {
              status: proof.status,
              utr: proof.utr,
              amount: Number(proof.amount),
              paidOn: proof.paid_on,
              rejectReason: proof.reject_reason,
              files: proof.files.length,
              submittedAt: proof.created_at,
            }
          : null,
        canSubmit: !razorpay && open && proof?.status !== 'pending' && proof?.status !== 'approved',
        limits: { files: MAX_PROOF_FILES, bytes: MAX_PROOF_BYTES },
      },
      { headers: { 'Cache-Control': 'private, no-store' } }
    )
  } catch (e) {
    return customerRefusal(e)
  }
}

/** POST multipart: files (one or more), utr, amount, paidOn. */
export async function handleBankTransferPost(request: NextRequest, orderId: string, userId: string, portal = false): Promise<NextResponse> {
  try {
    if (!isUuid(orderId)) throw new BankProofError('orderNotFound', 404)
    if (Number(request.headers.get('content-length')) > MAX_PROOF_BYTES + 64 * 1024) throw new BankProofError('fileSize', 413)
    const form = await readForm(request, 'bank-proof')
    if (!form) throw new BankProofError('files', 400)
    const parts = form.getAll('files')
    if (!parts.length || parts.length > MAX_PROOF_FILES) throw new BankProofError('files', 400)
    const files: { bytes: Buffer; name: string }[] = []
    for (const part of parts) {
      // Checked by shape, as form-file.ts does: the File class differs between runtimes.
      if (typeof part === 'string' || typeof part.arrayBuffer !== 'function') throw new BankProofError('files', 400)
      files.push({ bytes: Buffer.from(await part.arrayBuffer()), name: part.name || '' })
    }
    const text = (k: string) => String(form.get(k) ?? '').trim()
    const proof = await submitBankProof({
      orderId,
      userId,
      portal,
      utr: text('utr'),
      amount: await paidAmount(text('amount')),
      paidOn: text('paidOn'),
      files,
    })
    return NextResponse.json({ success: true, status: proof.status }, { status: 201 })
  } catch (e) {
    return customerRefusal(e)
  }
}

const RazorpayBankSchema = z.object({ razorpayOrderId: z.string().min(1).max(64), draftToken: z.string().nullish(), orderId: z.string().uuid().nullish() })

/** POST from Razorpay Checkout's payment.submit: place (or hold) the order that now waits for the transfer. */
export async function handleRazorpayBankPost(request: NextRequest, buyer: { userId: string; isBusiness: boolean }): Promise<NextResponse> {
  try {
    if (!(await getFeatureFlags()).razorpayBankTransferEnabled) throw new BankProofError('unavailable', 409)
    const parsed = parseBody(RazorpayBankSchema, await request.json().catch(() => ({})))
    if (!parsed.ok) return parsed.response
    const tenant = await resolveRequestTenant()
    const placed = await placeRazorpayBankOrder({
      ...parsed.data,
      ...buyer,
      store: tenant ? { tenantId: tenant.tenantId, slug: tenant.slug } : null,
    })
    return NextResponse.json(placed)
  } catch (e) {
    return customerRefusal(e)
  }
}

/** Admin queue: ?status=pending|approved|rejected&orderId=&limit=&offset= with short-lived file links, and the scope that decides. */
export async function handleBankProofList(request: NextRequest): Promise<NextResponse> {
  try {
    const sp = request.nextUrl.searchParams
    const status = sp.get('status')
    if (status && !PROOF_STATUSES.includes(status as ProofStatus)) throw new BankProofError('status', 400)
    const orderId = sp.get('orderId')
    if (orderId && !isUuid(orderId)) throw new BankProofError('orderNotFound', 404)
    const limit = Math.min(100, Math.max(1, parseInt(sp.get('limit') || '20', 10) || 20))
    const offset = Math.max(0, parseInt(sp.get('offset') || '0', 10) || 0)
    const [{ items, total }, bank, byOrderStaff] = await Promise.all([
      listProofs({ status: (status as ProofStatus) || null, orderId, limit, offset }),
      getBankDetails(),
      orderStaffConfirm(),
    ])
    return NextResponse.json({
      total,
      decideScope: byOrderStaff ? 'orders:write' : 'financial:write',
      bank: bank ? { holder: bank.holder, accountNumber: bank.accountNumber, ifsc: bank.ifsc } : null,
      items: await Promise.all(
        items.map(async p => ({
          ...p,
          files: await Promise.all(
            p.files.map(async f => ({ name: f.name, mime: f.mime, size: f.size, url: await presignObjectGet(f.key, 900).catch(() => null) }))
          ),
        }))
      ),
    })
  } catch (e) {
    return adminRefusal(e)
  }
}

const DecideSchema = z.object({ action: z.enum(['approve', 'reject']), reason: z.string().max(500).nullish() })

export async function handleBankProofDecide(request: NextRequest, proofId: string, admin: { adminId?: string | null }): Promise<NextResponse> {
  try {
    if (!isUuid(proofId)) throw new BankProofError('proofNotFound', 404)
    const parsed = parseBody(DecideSchema, await request.json().catch(() => ({})))
    if (!parsed.ok) return parsed.response
    const tenant = await resolveRequestTenant()
    const proof = await decideBankProof(proofId, parsed.data.action, {
      adminId: isUuid(admin.adminId) ? admin.adminId : null,
      reason: parsed.data.reason,
      store: tenant ? { tenantId: tenant.tenantId, slug: tenant.slug } : null,
    })
    return NextResponse.json({ success: true, status: proof.status })
  } catch (e) {
    return adminRefusal(e)
  }
}
