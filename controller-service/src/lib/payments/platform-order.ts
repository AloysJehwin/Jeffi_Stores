import { getCentralRazorpay } from '@/lib/payments/razorpay'

// An order on Jeffi's own Razorpay account for a platform charge (the site design paid for in Your site). Platform
// charges are made in rupees, from abroad too: the card is charged in rupees, as for wallet top-ups.
export async function createPlatformOrder(order: { amount: number; receipt: string; notes: Record<string, string> }) {
  return (await getCentralRazorpay()).orders.create({ ...order, currency: 'INR' })
}
