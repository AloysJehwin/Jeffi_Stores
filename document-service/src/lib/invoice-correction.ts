// An invoice staff corrected, or whose order changed after it was made, is drawn again as it is now under the same number,
// and says so. One registered for e-invoicing (IRN) never changes: the order page asks for a credit note instead.

export { isRegistered } from '@jeffi/gst'

/** What staff read when they try to change it. */
export const REGISTERED =
  'This invoice is registered for e-invoicing (IRN), so it can’t be changed. Raise a credit note for the difference instead.'

/** SELECT column: when the numbered invoice was last corrected, by staff or by a change of its order, or NULL. `o` is the orders alias. */
export const correctedAtSql = (o: string) => `GREATEST(${o}.invoice_corrected_at, (SELECT MAX(a.applied_at) FROM order_adjustments a
    WHERE a.order_id = ${o}.id AND a.status = 'applied' AND ${o}.invoice_number IS NOT NULL AND (${o}.irn IS NULL OR ${o}.irn_status = 'cancelled')
      AND a.applied_at > COALESCE(${o}.invoice_date, ${o}.created_at)))`

export const correctedAt = (v: unknown): string | null => (v ? new Date(v as string).toISOString() : null)
