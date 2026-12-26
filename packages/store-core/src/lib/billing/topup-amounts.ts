export const TOPUP_GST_RATE = 0.18
const r2 = (n: number) => Math.round(n * 100) / 100

/** Wallet top-ups: 18% GST on top of the credit (pay ₹1180 → ₹1000 balance). A store outside India pays the credit alone. */
export function topupAmounts(creditInr: number, india = true) {
  const gst = india ? r2(creditInr * TOPUP_GST_RATE) : 0
  return { credit: r2(creditInr), gst, total: r2(creditInr + gst) }
}
