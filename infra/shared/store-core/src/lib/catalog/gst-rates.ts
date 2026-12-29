// The one list of GST rates, with no imports: product checks, rate pickers and the import sheet all read it.

/** The GST rates a product or a bill line can carry: every rate picker offers these, product checks accept only them. */
export const ALLOWED_GST_RATES = [0, 0.25, 3, 5, 12, 18, 28, 40]

/** A GST rate as a rate picker's value: 18.00 gives '18' and 0.25 stays '0.25' (a whole-number round made it 0). */
export const gstRateValue = (rate: number) => String(Math.round(rate * 100) / 100)
