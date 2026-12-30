import 'server-only'
import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import QRCode from 'qrcode'
import { z } from 'zod'
import { ownOrderSql } from '@jeffi/api-contracts'
import { queryOne } from '@/lib/shared/db'
import { readForm } from '@/lib/shared/form-file'
import { BankProofError, latestProof } from '@/lib/payments/bank-transfer/proofs'
import { MAX_PROOF_BYTES, MAX_PROOF_FILES, paidAmount, submitManualProof } from '@/lib/payments/bank-transfer/submit'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { CLASSIC_METHOD_TYPES, MANUAL_MODE, METHOD_FIELDS, methodNotes, payeeLabelKey, publicManualMethod, type PublicManualMethod } from './catalog'
import { orderPayCode, payCodeKind, payReference } from './pay-codes'
import { normalizeReference, referenceOk } from './reference'
import { orderManualMethod, storePayee } from './settings'

/** HTTP handlers for a shopper paying an order with a manual method. The route authenticates and passes who asks. */

const isUuid = (v: string | null | undefined): v is string => !!v && z.string().uuid().safeParse(v).success

// Codes with their own message; the rest read the same as for a bank transfer.
const OWN = new Set(['reference', 'referenceOrFile', 'referenceFormat', 'notManual'])

// The app carries labels for the classic types only; the answer brings the newer types' in the shopper's language.
async function payeeLabels(method: PublicManualMethod | null): Promise<Record<string, string> | undefined> {
  if (!method || CLASSIC_METHOD_TYPES.includes(method.type)) return undefined
  const t = await getTranslations('checkout')
  // i18n-keys: checkout.manualPay.fields.*
  return Object.fromEntries(METHOD_FIELDS[method.type].map(f => [f, t(`manualPay.fields.${payeeLabelKey(method.type, f)}`)]))
}

// A code of ours with the order's amount (and number, where the format has a reference), unless the owner put up a QR.
// Pix also gives it as text to paste into a banking app.
async function payCode(method: PublicManualMethod, order: { number: string; total: number; currency: string }) {
  const kind = method.qrUrl ? null : payCodeKind(method.type, order.currency)
  if (!kind) return undefined
  // Only Pix and PayNow codes carry the store's name or city.
  const none = { name: '', city: '' }
  const code = orderPayCode(method, order, kind === 'pix' || kind === 'paynow' ? await storePayee().catch(() => none) : none)
  if (!code) return undefined
  try {
    const t = await getTranslations('checkout')
    const image = await QRCode.toDataURL(code.text, { margin: 1, width: 300, errorCorrectionLevel: 'M' })
    return { kind: code.kind, image, hint: t('manualPay.codeHint'), ...(code.kind === 'pix' ? { copy: { label: t('manualPay.pixCopy'), text: code.text } } : {}) }
  } catch (e) {
    console.error('[manual-pay] code', e)
    return undefined
  }
}

async function refused(e: unknown): Promise<NextResponse> {
  const t = await getTranslations('checkout')
  const known = e instanceof BankProofError
  if (!known) console.error('[manual-pay]', e)
  const code = known ? e.code : 'failed'
  // i18n-keys: checkout.manualPay.errors.*, checkout.bankTransfer.errors.*
  return NextResponse.json({ error: t(OWN.has(code) ? `manualPay.errors.${code}` : `bankTransfer.errors.${code}`), code }, { status: known ? e.status : 500 })
}

/** GET: where to pay (the method's payee details while the order is open) and where the shopper's record stands. */
export async function handleManualPayGet(orderId: string, userId: string, portal = false): Promise<NextResponse> {
  try {
    if (!isUuid(orderId)) throw new BankProofError('orderNotFound', 404)
    const order = await queryOne<{ order_number: string; total_amount: string; currency: string; payment_mode: string | null; payment_status: string; status: string }>(
      `SELECT order_number, total_amount, currency, payment_mode, payment_status, status FROM orders WHERE id = $1 AND ${ownOrderSql('orders', '$2', portal)}`,
      [orderId, userId]
    )
    if (!order) throw new BankProofError('orderNotFound', 404)
    if (order.payment_mode !== MANUAL_MODE) throw new BankProofError('notManual', 409)
    const [method, proof] = await Promise.all([orderManualMethod(orderId), latestProof(orderId)])
    const open = order.payment_status !== 'paid' && order.payment_status !== 'refunded' && order.status !== 'cancelled'
    const labels = await payeeLabels(method)
    // Abroad the answer brings the app, in the shopper's language, the reference rule's words and the method's notes.
    const tc = (await getStoreRegion()).isIndia ? null : await getTranslations('checkout')
    // i18n-keys: checkout.manualPay.notes.*
    const notes = tc && method ? methodNotes(method.type).map(n => tc(`manualPay.notes.${n}`)) : []
    const qr = open && method ? await payCode(method, { number: order.order_number, total: Number(order.total_amount), currency: order.currency }) : undefined
    // The order number as the method's format takes it, when that cuts or drops characters.
    const reference = open && method ? payReference(method.type, order.order_number) : null
    return NextResponse.json(
      {
        order: { id: orderId, number: order.order_number, total: Number(order.total_amount), currency: order.currency.trim(), status: order.status, paymentStatus: order.payment_status },
        method: method && (open ? method : publicManualMethod({ ...method, payee: {}, link: '', qrUrl: '', instructions: '' })),
        proof: proof
          ? {
              status: proof.status,
              reference: proof.utr,
              amount: Number(proof.amount),
              paidOn: proof.paid_on,
              rejectReason: proof.reject_reason,
              files: proof.files.length,
              submittedAt: proof.created_at,
            }
          : null,
        canSubmit: !!method && open && proof?.status !== 'pending' && proof?.status !== 'approved',
        limits: { files: MAX_PROOF_FILES, bytes: MAX_PROOF_BYTES },
        ...(labels ? { labels } : {}),
        ...(qr ? { qr } : {}),
        ...(reference && reference !== order.order_number ? { reference } : {}),
        ...(tc ? { referenceFormat: tc('manualPay.errors.referenceFormat') } : {}),
        ...(notes.length ? { notes } : {}),
      },
      { headers: { 'Cache-Control': 'private, no-store' } }
    )
  } catch (e) {
    return refused(e)
  }
}

/** POST multipart: reference, amount, paidOn, and files when the method asks for a screenshot. */
export async function handleManualPayPost(request: NextRequest, orderId: string, userId: string, portal = false): Promise<NextResponse> {
  try {
    if (!isUuid(orderId)) throw new BankProofError('orderNotFound', 404)
    if (Number(request.headers.get('content-length')) > MAX_PROOF_BYTES + 64 * 1024) throw new BankProofError('fileSize', 413)
    const form = await readForm(request, 'manual-proof')
    if (!form) throw new BankProofError('files', 400)
    const parts = form.getAll('files')
    if (parts.length > MAX_PROOF_FILES) throw new BankProofError('files', 400)
    const files: { bytes: Buffer; name: string }[] = []
    for (const part of parts) {
      // Checked by shape, as form-file.ts does: the File class differs between runtimes.
      if (typeof part === 'string' || typeof part.arrayBuffer !== 'function') throw new BankProofError('files', 400)
      files.push({ bytes: Buffer.from(await part.arrayBuffer()), name: part.name || '' })
    }
    const text = (k: string) => String(form.get(k) ?? '').trim()
    // A store abroad has one rule for a reference; an Indian store takes what it always took.
    const reference = normalizeReference(text('reference'))
    if (reference && !referenceOk(reference) && !(await getStoreRegion()).isIndia) throw new BankProofError('referenceFormat', 400)
    const proof = await submitManualProof({
      orderId,
      userId,
      portal,
      utr: text('reference'),
      amount: await paidAmount(text('amount')),
      paidOn: text('paidOn'),
      files,
    })
    return NextResponse.json({ success: true, status: proof.status }, { status: 201 })
  } catch (e) {
    return refused(e)
  }
}
