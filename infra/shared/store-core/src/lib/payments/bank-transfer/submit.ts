import 'server-only'
import { randomUUID } from 'crypto'
import { after } from 'next/server'
import { getLocale } from 'next-intl/server'
import { ownOrderSql } from '@jeffi/api-contracts'
import { readTypedAmount } from '@jeffi/i18n'
import { queryOne } from '@/lib/shared/db'
import { deleteObjectKey, putObjectBuffer } from '@/lib/shared/s3'
import { sendPaymentStatusUpdate } from '@/lib/email'
import { sendRecordedPaymentNotification } from '@/lib/email/recorded-payment'
import { moneyCurrency } from '@/lib/orders/store-money'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { resolveTenant, runWithTenantContext } from '@/lib/tenancy/tenant-context'
import { orderStaffConfirm } from './access'
import { cleanUtr, typedChecks } from './match'
import { readProof } from './read'
import { getBankDetails } from './settings'
import { BankProofError, insertProof, latestProof, proofCount, type BankProof, type ProofFile } from './proofs'
import { MANUAL_MODE, type PublicManualMethod } from '@/lib/payments/manual-methods/catalog'
import { orderManualMethod } from '@/lib/payments/manual-methods/settings'

export const MAX_PROOF_FILES = 5
// All files together: Next gives a route behind middleware only the first 10 MB of a body.
export const MAX_PROOF_BYTES = 9 * 1024 * 1024
const MAX_PROOFS_PER_ORDER = 10
const UTR_RE = /^[A-Z0-9]{8,35}$/
// A manual method's transaction ID is the shopper's free text (PayPal, Wise, PIX ids look nothing alike).
const MAX_REFERENCE = 100

const TYPES: { mime: string; ext: string; is: (b: Buffer) => boolean }[] = [
  { mime: 'image/jpeg', ext: 'jpg', is: b => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mime: 'image/png', ext: 'png', is: b => b.subarray(0, 4).toString('hex') === '89504e47' },
  { mime: 'image/webp', ext: 'webp', is: b => b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP' },
  { mime: 'application/pdf', ext: 'pdf', is: b => b.toString('ascii', 0, 5) === '%PDF-' },
]

/** YYYY-MM-DD that exists and is not ahead of today anywhere on earth. */
function validPaidOn(v: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false
  const d = new Date(`${v}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v && v >= '2020-01-01' && d.getTime() <= Date.now() + 86_400_000
}

async function inBackground(job: () => Promise<unknown>) {
  const tenant = await resolveTenant().catch(() => null)
  const run = () => (tenant ? runWithTenantContext(tenant, job) : job()).catch(err => console.error('[bank-transfer] background job failed', err))
  try {
    after(run)
  } catch {
    void run()
  }
}

export interface ProofInput {
  orderId: string
  userId: string
  /** Asked from the business portal (ownOrderSql). */
  portal?: boolean
  utr: string
  amount: number
  paidOn: string
  files: { bytes: Buffer; name: string }[]
}

/** The amount as the page sends it, or as somebody typed it in the app. NaN, which no proof takes, when it can't be read. */
export const paidAmount = async (text: string): Promise<number> =>
  readTypedAmount(text, (await getStoreRegion()).currency, await getLocale()) ?? NaN

export const submitBankProof = (input: ProofInput) => submitProof(input, 'bank_transfer')

/** A manual-method payment (PayPal, Wise…): the reference and files are needed only as the method asks. */
export const submitManualProof = (input: ProofInput) => submitProof(input, MANUAL_MODE)

async function submitProof(input: ProofInput, mode: 'bank_transfer' | typeof MANUAL_MODE): Promise<BankProof> {
  const manual = mode === MANUAL_MODE
  const utr = manual ? input.utr.replace(/\s+/g, ' ').trim() : cleanUtr(input.utr)
  if (manual ? utr.length > MAX_REFERENCE : !UTR_RE.test(utr)) throw new BankProofError(manual ? 'reference' : 'utr', 400)
  if (!(input.amount > 0 && input.amount < 1e9)) throw new BankProofError('amount', 400)
  if (!validPaidOn(input.paidOn)) throw new BankProofError('date', 400)
  if ((!manual && !input.files.length) || input.files.length > MAX_PROOF_FILES) throw new BankProofError('files', 400)
  if (input.files.reduce((n, f) => n + f.bytes.length, 0) > MAX_PROOF_BYTES) throw new BankProofError('fileSize', 400)
  const files = input.files.map(f => {
    if (!f.bytes.length) throw new BankProofError('files', 400)
    const type = TYPES.find(t => t.is(f.bytes))
    if (!type) throw new BankProofError('fileType', 400)
    return { bytes: f.bytes, name: f.name.slice(0, 120) || `proof.${type.ext}`, mime: type.mime, ext: type.ext }
  })

  const order = await queryOne<{
    order_number: string
    total_amount: string
    currency: string | null
    payment_mode: string | null
    payment_status: string
    status: string
    customer_email: string | null
    customer_name: string | null
  }>(
    `SELECT order_number, total_amount, currency, payment_mode, payment_status, status, customer_email, customer_name FROM orders
      WHERE id = $1 AND ${ownOrderSql('orders', '$2', input.portal === true)}`,
    [input.orderId, input.userId]
  )
  if (!order) throw new BankProofError('orderNotFound', 404)
  if (order.payment_mode !== mode) throw new BankProofError(manual ? 'notManual' : 'notBankTransfer', 409)
  let method: PublicManualMethod | null = null
  if (manual) {
    method = await orderManualMethod(input.orderId)
    if (!method) throw new BankProofError('notManual', 409)
    if (method.requireReference && !utr) throw new BankProofError('reference', 400)
    if (method.requireScreenshot && !files.length) throw new BankProofError('files', 400)
    if (!utr && !files.length) throw new BankProofError('referenceOrFile', 400)
  }
  if (order.payment_status === 'paid' || order.payment_status === 'refunded') throw new BankProofError('alreadyPaid', 409)
  if (order.status === 'cancelled') throw new BankProofError('cancelled', 409)
  if ((await latestProof(input.orderId))?.status === 'pending') throw new BankProofError('underReview', 409)
  if ((await proofCount(input.orderId)) >= MAX_PROOFS_PER_ORDER) throw new BankProofError('tooMany', 429)

  const id = randomUUID()
  const stored: ProofFile[] = []
  for (const f of files) {
    const key = `payment-proofs/${input.orderId}/${id}/${randomUUID()}.${f.ext}`
    await putObjectBuffer(key, f.bytes, f.mime)
    stored.push({ key, name: f.name, mime: f.mime, size: f.bytes.length })
  }
  const bank = manual ? null : await getBankDetails().catch(() => null)
  const expected = {
    utr,
    paidOn: input.paidOn,
    typedAmount: input.amount,
    orderTotal: Number(order.total_amount),
    accountNumber: (manual ? method?.payee.account : bank?.accountNumber) ?? null,
    currency: moneyCurrency(order.currency),
  }
  const proof = await insertProof({ id, orderId: input.orderId, utr, amount: input.amount, paidOn: input.paidOn, files: stored, checks: typedChecks(expected), method })
  if (!proof) {
    await Promise.all(stored.map(f => deleteObjectKey(f.key).catch(() => {})))
    throw new BankProofError('underReview', 409)
  }
  // OCR takes seconds and may fail; the customer's submission waits for neither.
  if (files.length) await inBackground(() => readProof(proof.id, files, expected))
  if (order.customer_email) {
    const mail = [order.customer_email, order.customer_name || '', order.order_number, input.orderId, 'proof_received', Number(order.total_amount)] as const
    // Not left running by itself: once after() work starts, it can't read the request and goes out as the platform's.
    await inBackground(() => (method ? sendPaymentStatusUpdate(...mail, undefined, { method: method.name }) : sendPaymentStatusUpdate(...mail)))
  }
  // Abroad a manual method is the only way to be paid, and Payment confirmations may not be in the store's plan.
  if (method && !(await getStoreRegion()).isIndia) {
    const payment = {
      orderId: input.orderId, orderNumber: order.order_number, method: method.name, total: Number(order.total_amount),
      currency: moneyCurrency(order.currency), amount: input.amount, paidOn: input.paidOn, reference: utr,
    }
    await inBackground(async () => sendRecordedPaymentNotification(payment, (await orderStaffConfirm()) ? 'orders:read' : 'financial:read'))
  }
  return proof
}
