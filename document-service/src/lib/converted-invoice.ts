import { queryOne } from '@jeffi/tenancy'
import { documentUrl, orderUrlById } from './customer-links'
import { sendInvoiceFinalizedEmail } from './mail'
import { sendBusinessInvoiceGeneratedEmail } from './mail-business'
import { mailOutcome } from './mail-outcome'
import { invoiceReply } from './reply-context'

/** An order made from a quotation, with its number. */
export interface ConvertedOrder {
  id: string
  order_number: string
  invoice_number: string
  customer_email: string
  customer_name: string
  total: number
  paid: boolean
  /** The quotation answered a request of the business portal. */
  from_rfq: boolean
}

/** Mails its invoice. The invoice stands either way; the answer says whether its mail went. */
export const mailConvertedInvoice = (o: ConvertedOrder) =>
  mailOutcome(async () => {
    // The store's invoice host serves /<token> (invoice-{slug}. on a tenant). Without a token,
    // the order's own page on the customer's portal.
    const row = await queryOne<{ view_token: string }>(`SELECT view_token FROM orders WHERE id = $1`, [o.id])
    const url = row?.view_token ? await documentUrl('invoice', row.view_token) : await orderUrlById(o.id)
    const reply = await invoiceReply(o.id)
    // B2B (came from an RFQ) → business-specific email; regular → standard invoice email.
    // Never send both: the customer would receive two identical emails.
    return o.from_rfq
      ? sendBusinessInvoiceGeneratedEmail(o.customer_email, o.customer_name, o.invoice_number, o.order_number, o.total, url, reply, { paid: o.paid })
      : sendInvoiceFinalizedEmail(o.customer_email, o.customer_name, o.invoice_number, o.total, o.order_number, url, reply, { paid: o.paid })
  })

/** In the transaction that numbers an order: whether it has no number yet. Its row stays locked, so one of two at once hears yes. */
export const unnumbered = async (client: { query: (sql: string, params?: any[]) => Promise<any> }, orderId: string): Promise<boolean> => {
  const { rows } = await client.query(`SELECT invoice_number FROM orders WHERE id = $1 FOR UPDATE`, [orderId])
  return rows.length > 0 && !rows[0].invoice_number
}

/**
 * After an order got its number: one made from a quotation waited for its goods until now (convert-to-invoice.ts), so
 * its invoice is mailed as the conversion would have. The shop's own orders mail theirs. Never throws.
 */
export async function mailIfItWaited(orderId: string): Promise<void> {
  try {
    const o = await queryOne<ConvertedOrder>(
      `SELECT o.id, o.order_number, o.invoice_number, o.customer_email, o.customer_name, o.total_amount::float8 AS total,
              o.payment_status = 'paid' AS paid, EXISTS (SELECT 1 FROM business_rfqs r WHERE r.converted_quotation_id = q.id) AS from_rfq
         FROM orders o JOIN quotations q ON q.converted_order_id = o.id
        WHERE o.id = $1 AND o.invoice_number IS NOT NULL AND o.customer_email <> ''`,
      [orderId]
    )
    if (!o) return
    const { emailed, emailError } = await mailConvertedInvoice(o)
    if (!emailed) console.error('[converted-invoice] mail', orderId, emailError)
  } catch (err) {
    console.error('[converted-invoice]', orderId, err instanceof Error ? err.message : err)
  }
}
