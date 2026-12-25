import { getCentralRazorpay } from '@/lib/payments/razorpay'

/** Platform charges are made in rupees, from abroad too: the card is charged in rupees, as for wallet top-ups. */
export const PLATFORM_ORDER_CURRENCY = 'INR'

// An order on Jeffi's own Razorpay account for a platform charge (the site design paid for in Your site).
export async function createPlatformOrder(order: { amount: number; receipt: string; notes: Record<string, string> }) {
  return (await getCentralRazorpay()).orders.create({ ...order, currency: PLATFORM_ORDER_CURRENCY })
}
