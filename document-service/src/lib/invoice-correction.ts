// An order changed after its invoice was made is drawn again as it is now, under the same number, and says so.
// An invoice registered for e-invoicing (IRN) never changes: the order page asks for a credit note instead.

/** SELECT column: the last order change applied after the invoice was numbered, or NULL. `o` is the orders alias. */
export const correctedAtSql = (o: string) => `(SELECT MAX(a.applied_at) FROM order_adjustments a
    WHERE a.order_id = ${o}.id AND a.status = 'applied' AND ${o}.invoice_number IS NOT NULL AND ${o}.irn IS NULL
      AND a.applied_at > COALESCE(${o}.invoice_date, ${o}.created_at))`

export const correctedAt = (v: unknown): string | null => (v ? new Date(v as string).toISOString() : null)
