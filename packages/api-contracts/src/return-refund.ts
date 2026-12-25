// What a return gives back, as the server stores and settles it, for the return forms of the shop and the phone app.
// A line gives back the part of its whole refundable sum that was sent back (createReturnRequest); the return charge
// comes off the total once, never more than it (the return's close).

const cents = (n: number) => Math.round(n * 100) / 100

/** The refund for `returned` of a line's `quantity`, `sum` being what all of it gives back. */
export function lineRefund(sum: number, quantity: number, returned: number): number {
  if (!(quantity > 0) || !(returned > 0)) return 0
  return cents((sum * Math.min(returned, quantity)) / quantity)
}

/** A return's refund from its lines': their total, at most what the order cost, less the return charge. */
export function returnRefund(lines: number[], charge = 0, orderTotal?: number | null): { gross: number; charge: number; net: number } {
  const asked = cents(lines.reduce((s, n) => s + n, 0))
  const gross = orderTotal != null && Number.isFinite(orderTotal) ? Math.min(asked, orderTotal) : asked
  const taken = Math.min(Math.max(0, Number(charge) || 0), gross)
  return { gross, charge: taken, net: cents(gross - taken) }
}
