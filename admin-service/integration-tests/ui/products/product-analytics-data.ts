import type { ProductAnalytics } from '@/lib/shared/admin-product-analytics'

const buyers = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ orderNumber: `ORD${i}`, createdAt: '2026-03-01T10:00:00Z', quantity: 2, total: 1500 + i, customerName: `Buyer ${i}` }))

/** A made-up product with two options: one changed its price on 15 February, from 120 to 100. */
export const ANALYTICS = {
  product: { id: 'p1', name: 'Widget', sku: 'W-1', slug: 'widget', brandName: 'Acme', stock: 4, basePrice: 100 },
  days: 30,
  period: { from: '2026-01-31', to: '2026-03-01' },
  previous: { from: '2026-01-01', to: '2026-01-30' },
  totals: { views: 1200, uniqueViewers: 800, cartAdds: 90, orders: 12, revenue: 18000, quantitySold: 20, avgPrice: 87.5, conversionRate: 1, cartConversionRate: 13, revenuePerView: 15, activeCarts: 3 },
  before: { views: 1000, uniqueViewers: 700, cartAdds: 10, orders: 10, revenue: 9000, quantitySold: 16, avgPrice: 100, conversionRate: 1, cartConversionRate: 50, revenuePerView: 9 },
  customers: { people: 9, returning: 4, before: { people: 6, returning: 1 } },
  profit: {
    now: { profit: 4200, margin: 0.28, costPerPiece: 61.5, discount: 900, discountShare: 0.05, lines: 14, costedLines: 12 },
    before: { profit: 2000, margin: 0.25, costPerPiece: 60, discount: 0, discountShare: 0, lines: 10, costedLines: 10 },
  },
  price: {
    items: [
      { key: 'v1', name: 'Red' },
      { key: 'v2', name: 'Blue' },
    ],
    item: 'v1',
    bucket: 'day',
    figures: { now: 100, before: 120, last: { at: '2026-02-15T06:00:00.000Z', from: 120, to: 100, change: -16.7 }, since: '2025-06-01T06:00:00.000Z', changes: 1, changesBefore: 0, low: 100, high: 120, got: 90, shown: 110, gotBefore: 118 },
    bars: [
      { from: '2026-02-10', to: '2026-02-10', units: 2, revenue: 240 },
      { from: '2026-02-15', to: '2026-02-15', units: 7, revenue: 700 },
    ],
    line: [
      { day: '2026-01-31', value: 120 },
      { day: '2026-02-15', value: 100 },
    ],
    marks: [{ day: '2026-02-15', from: 120, to: 100, change: -16.7 }],
    effects: [
      { id: 'e2', at: '2026-02-27T06:00:00.000Z', by: null, from: 100, to: 101, change: 1, before: { days: 12, units: 1, revenue: 100, profit: 30 }, after: null, again: null },
      { id: 'e1', at: '2026-02-15T06:00:00.000Z', by: 'Asha', from: 120, to: 100, change: -16.7, before: { days: 14, units: 0.5, revenue: 60, profit: 20 }, after: { days: 12, units: 1, revenue: 100, profit: 30 }, again: null },
    ],
    margin: {
      selling: [
        { day: '2026-01-31', value: 100 },
        { day: '2026-02-15', value: 80 },
      ],
      buying: [{ day: '2026-01-31', value: 60 }],
    },
  },
  stock: { onHand: 40, daysLeft: 60, sellThrough: 1 / 3, value: 2460, uncosted: 3 },
  after: { sold: 20, returned: 2, soldBefore: 16, returnedBefore: 0, rating: 4.25, reviews: 8, newReviews: 2, newReviewsBefore: 1, wishlists: 11, wishlisted: 5, wishlistedBefore: 2 },
  timeSeries: [{ date: '2026-03-01', views: 5, carts: 1, orders: 0 }],
  referrers: [{ referrer: 'google.com', sessions: 400 }],
  recentBuyers: buyers(7),
  variantBreakdown: [
    { key: 'v1', variantName: 'Red', orders: 5, quantity: 8, revenue: 8000, share: 8 / 18, profit: 2000, priceNow: 100 },
    { key: 'p', variantName: null, orders: 7, quantity: 12, revenue: 10000, share: 10 / 18, profit: null, priceNow: 99.5 },
  ],
} satisfies ProductAnalytics as ProductAnalytics
