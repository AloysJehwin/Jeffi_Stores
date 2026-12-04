/** SQL: the order carries AJIO's invoice number. It sits on the order alone (every invoice of ours also
 * has an invoices row), so we hold no PDF and offer none. document-service lib/marketplace-guard.ts matches. */
export const ajioInvoiceSql = (o: string) =>
  `(${o}.source IS NOT DISTINCT FROM 'ajio' AND ${o}.invoice_number IS NOT NULL AND NOT EXISTS (SELECT 1 FROM invoices ai WHERE ai.order_id = ${o}.id))`
