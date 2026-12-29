/** The e-invoice portal holds this invoice under its IRN, so it never changes again; a cancelled registration no longer holds it. */
export const isRegistered = (o: { irn?: string | null; irn_status?: string | null }): boolean => !!o.irn && o.irn_status !== 'cancelled'

/** This invoice needs an e-invoice: GST on it and a buyer with a GSTIN, or a sale abroad. Without any GST it is a bill of supply, which has none. */
export const needsEInvoice = (o: { export_type?: string | null; buyer_gstin?: string | null; cgst_amount?: unknown; sgst_amount?: unknown; igst_amount?: unknown }): boolean =>
  !!(o.export_type || (o.buyer_gstin && [o.cgst_amount, o.sgst_amount, o.igst_amount].some(v => Number(v) > 0)))
