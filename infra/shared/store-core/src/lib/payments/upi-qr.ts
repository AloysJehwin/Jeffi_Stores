import 'server-only'
import sharp from 'sharp'
import { query, resolveRequestTenant } from '@/lib/shared/db'
import { getRazorpayInstanceFor } from '@/lib/payments/razorpay'
import QRCode from 'qrcode'
import { resolveUpiProvider } from '@/lib/payments/upi/creds'
import { isFlagship } from '@/lib/payments/webhook-tenant'
import { isRazorpayCurrency } from '@/lib/payments/razorpay-currency'
import { upiPayUri } from '@/lib/payments/upi/pay-uri'
import { resilientFetch } from '@jeffi/resilience'

// Razorpay's QR poster is 674×1644; the QR square sits at these proportional bounds.
const RZP_QR_LEFT_RATIO = 136 / 674
const RZP_QR_TOP_RATIO = 648 / 1644
const RZP_QR_SIZE_RATIO = 399 / 674

export async function cropRazorpayQr(imageUrl: string): Promise<string> {
  const imgRes = await resilientFetch('media-fetch', imageUrl, undefined, { timeoutMs: 15_000 })
  const buf = Buffer.from(await imgRes.arrayBuffer())
  const meta = await sharp(buf).metadata()
  const w = meta.width!
  const h = meta.height!
  const cropped = await sharp(buf)
    .extract({
      left: Math.round(w * RZP_QR_LEFT_RATIO),
      top: Math.round(h * RZP_QR_TOP_RATIO),
      width: Math.round(w * RZP_QR_SIZE_RATIO),
      height: Math.round(w * RZP_QR_SIZE_RATIO),
    })
    .resize(300, 300)
    .png()
    .toBuffer()
  return `data:image/png;base64,${cropped.toString('base64')}`
}

/** The order is in a currency UPI can't collect. */
export class UpiQrCurrencyError extends Error {
  readonly status = 409
  constructor() {
    super('UPI QR collects rupees only; this order is in another currency')
    this.name = 'UpiQrCurrencyError'
  }
}

/**
 * A single-use UPI QR for an order, valid 24 hours, on the store's own Razorpay account when it has one.
 * Its notes name the store and order, so the host-less webhook can mark the right order paid.
 */
export async function createOrderUpiQr(opts: {
  order: { id: string; order_number: string; currency: string | null }
  amountPaise: number
  name: string
  description: string
}): Promise<{ qrId: string; qrImageUrl: string }> {
  if (!isRazorpayCurrency(opts.order.currency)) throw new UpiQrCurrencyError()
  const tenant = await resolveRequestTenant()
  // A store collecting to its own UPI ID (UPG) has no gateway QR: a static one of its UPI ID, amount and order number.
  const upi = tenant?.tenantId && !isFlagship(tenant) ? await resolveUpiProvider(tenant.tenantId).catch(() => null) : null
  if (upi?.provider === 'upg') {
    const vpa = upi.vpa
    const upiUri = upiPayUri({ vpa, payeeName: opts.name, amountPaise: opts.amountPaise, reference: opts.order.order_number })
    const qrImageUrl = await QRCode.toDataURL(upiUri, { margin: 1, width: 300, errorCorrectionLevel: 'M' })
    const qrId = `upi_static_${opts.order.id}`
    await query(
      `UPDATE orders SET razorpay_qr_id = $1, razorpay_qr_image_url = $2, payment_mode = 'upi_qr', updated_at = NOW() WHERE id = $3`,
      [qrId, qrImageUrl, opts.order.id]
    )
    return { qrId, qrImageUrl }
  }
  const { instance } = await getRazorpayInstanceFor(tenant?.tenantId)
  const qr = await (instance as any).qrCode.create({
    type: 'upi_qr',
    name: opts.name,
    usage: 'single_use',
    fixed_amount: true,
    payment_amount: opts.amountPaise,
    description: opts.description,
    close_by: Math.floor(Date.now() / 1000) + 24 * 60 * 60,
    notes: {
      order_id: opts.order.id,
      order_number: opts.order.order_number,
      ...(tenant?.tenantId ? { tenant_id: tenant.tenantId } : {}),
      ...(tenant?.slug ? { tenant_slug: tenant.slug } : {}),
    },
  })
  const qrImageUrl = await cropRazorpayQr(qr.image_url).catch(() => qr.image_url as string)
  await query(
    `UPDATE orders SET razorpay_qr_id = $1, razorpay_qr_image_url = $2, payment_mode = 'upi_qr', updated_at = NOW() WHERE id = $3`,
    [qr.id, qrImageUrl, opts.order.id]
  )
  return { qrId: qr.id, qrImageUrl }
}
