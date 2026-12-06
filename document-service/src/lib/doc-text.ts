// Words and dates for a document's language are shared with the store apps' PDFs; quotations name their recipient here.
export * from '@jeffi/i18n/documents'

/** Quotations are mailed to the consignee, else the buyer. */
export const QUOTATION_RECIPIENT = `LOWER(users.email) = LOWER(COALESCE(NULLIF(quotations.consignee_email, ''), quotations.buyer_email))`
