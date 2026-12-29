/**
 * Razorpay Checkout's bank transfer has no success callback: `payment.submit` says the customer chose it, the order
 * is then placed as awaiting payment, and the webhook marks it paid.
 */
export function watchBankTransfer(
  rzp: { on: (event: string, cb: (data: any) => void) => void },
  body: { razorpayOrderId: string; draftToken?: string | null; orderId?: string | null },
  headers?: Record<string, string>
) {
  let placed: Promise<string | null> | null = null
  rzp.on('payment.submit', data => {
    if (data?.method !== 'bank_transfer' || placed) return
    placed = fetch('/api/razorpay/bank-transfer', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
      keepalive: true,
    })
      .then(res => (res.ok ? res.json() : null))
      .then(data => (data?.orderId as string | undefined) ?? null)
      .catch(() => null)
  })
  return {
    submitted: () => placed !== null,
    /** The order now waiting for the transfer; null when bank transfer was not chosen or it could not be placed. */
    orderId: () => placed ?? Promise.resolve(null),
  }
}
