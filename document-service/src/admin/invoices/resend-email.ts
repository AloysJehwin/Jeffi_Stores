import { NextRequest, NextResponse } from '../../next'
import { authenticateAdmin } from '../../auth'
import { hasScope } from '../../lib/scopes'
import { marketplaceRefusal } from '../../lib/marketplace-guard'
import { queryOne } from '@jeffi/tenancy'
import { sendInvoiceFinalizedEmail } from '../../lib/mail'
import { mailFailure } from '../../lib/mail-outcome'
import { invoiceReply } from '../../lib/reply-context'
import { documentUrl } from '../../lib/customer-links'


export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const admin = await authenticateAdmin(request)
    if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!hasScope(admin.role, admin.scopes, 'invoices:write'))
      return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })

    const order = await queryOne<any>(
      `SELECT customer_email, customer_name, invoice_number, total_amount, order_number, view_token, source, payment_status FROM orders WHERE id = $1`,
      [id]
    )
    if (!order) return NextResponse.json({ error: 'Invoice not found' }, { status: 404 })
    const refused = marketplaceRefusal(order.source)
    if (refused) return NextResponse.json({ error: refused }, { status: 409 })
    if (!order.customer_email) return NextResponse.json({ error: 'No email address on file' }, { status: 400 })
    if (!order.invoice_number) return NextResponse.json({ error: 'Invoice not yet finalized' }, { status: 400 })

    const viewUrl = await documentUrl('invoice', order.view_token)

    const sent = await sendInvoiceFinalizedEmail(
      order.customer_email,
      order.customer_name,
      order.invoice_number,
      Number(order.total_amount),
      order.order_number,
      viewUrl,
      await invoiceReply(id),
      { paid: order.payment_status === 'paid' }
    )
    // Not sent (an empty wallet is 402): say so, in the message service's words.
    const failed = mailFailure(sent)
    if (failed) return NextResponse.json({ error: failed.error }, { status: failed.status })

    return NextResponse.json({ success: true })
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Internal server error' }, { status: 500 })
  }
}
