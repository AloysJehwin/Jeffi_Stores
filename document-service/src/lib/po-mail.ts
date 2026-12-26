import { queryOne } from '@jeffi/tenancy'
import { documentUrl } from './customer-links'
import { sendPurchaseOrderEmail } from './mail'
import { mailOutcome } from './mail-outcome'
import { purchaseOrderLines } from './po-lines'

/** Mails a purchase order that was marked as sent to its supplier. Null: the supplier has no address. The order stays
 *  sent either way (a paper can go by hand); the answer says whether the mail went. */
export async function mailSentPurchaseOrder(id: string): Promise<Awaited<ReturnType<typeof mailOutcome>> | null> {
  try {
    const po = await queryOne<any>(
      `SELECT po.*, s.name AS supplier_name, s.contact_name, s.email AS supplier_email
       FROM purchase_orders po
       JOIN suppliers s ON s.id = po.supplier_id
       WHERE po.id = $1`,
      [id]
    )
    const lines = await purchaseOrderLines(id)
    if (!po?.supplier_email) return null
    return await mailOutcome(async () =>
      sendPurchaseOrderEmail(
        po.supplier_email,
        po.contact_name || '',
        po.supplier_name,
        po.po_number,
        parseFloat(po.total_amount),
        (lines || []).map((it: any) => ({ ...it, quantity: parseFloat(it.quantity), unit_cost: parseFloat(it.unit_cost) })),
        po.view_token ? await documentUrl('purchaseorder', po.view_token) : undefined
      )
    )
  } catch (_) {
    return { emailed: false, emailError: 'The email could not be sent.' }
  }
}
