import { invoiceIssuingChannels } from './channels'

/** SQL: the order carries the marketplace's own invoice number (AJIO's, JioMart's: the description's
 * issuesInvoiceNumbers). It sits on the order alone (every invoice of ours also has an invoices row), so we hold no
 * PDF, offer none and never number over it. document-service lib/marketplace-guard.ts matches. */
export const theirInvoiceSql = (o: string) =>
  `(${o}.source IN (${invoiceIssuingChannels().map(c => `'${c}'`).join(', ')}) AND ${o}.invoice_number IS NOT NULL AND NOT EXISTS (SELECT 1 FROM invoices ai WHERE ai.order_id = ${o}.id))`
