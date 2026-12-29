import type { MarketStatus } from './types'

// The marketplace fulfilment stages (client-safe: no server imports). They are the Stage filter on Orders -> All orders.

export const QUEUE_BUCKETS = ['new', 'to_pack', 'rtd', 'shipped', 'closed'] as const
export type QueueBucket = (typeof QUEUE_BUCKETS)[number]

export const BUCKET_STATUSES: Record<QueueBucket, MarketStatus[]> = {
  new: ['created'],
  to_pack: ['accepted', 'packed'],
  rtd: ['ready_to_dispatch'],
  shipped: ['shipped', 'delivered'],
  closed: ['cancelled', 'rejected', 'returned'],
}

export const BUCKET_LABELS: Record<QueueBucket, string> = {
  new: 'New',
  to_pack: 'To pack',
  rtd: 'Ready to dispatch',
  shipped: 'Shipped',
  closed: 'Cancelled / returned',
}
