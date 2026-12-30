import type { Tone } from '@/components/admin/kit/tones'

// The marketplaces' states with their tone, kept out of the client modules so server components can read them.

export const MARKET_STATUS: Record<string, { label: string; tone: Tone }> = {
  created: { label: 'New', tone: 'amber' },
  accepted: { label: 'Accepted', tone: 'blue' },
  packed: { label: 'Packed', tone: 'blue' },
  ready_to_dispatch: { label: 'Ready to dispatch', tone: 'blue' },
  shipped: { label: 'Shipped', tone: 'green' },
  delivered: { label: 'Delivered', tone: 'green' },
  cancelled: { label: 'Cancelled', tone: 'muted' },
  rejected: { label: 'Rejected', tone: 'red' },
  returned: { label: 'Returned', tone: 'amber' },
}

export const RETURN_STATUS: Record<string, { label: string; tone: Tone }> = {
  initiated: { label: 'Initiated', tone: 'amber' },
  in_transit: { label: 'In transit', tone: 'blue' },
  received: { label: 'Received', tone: 'blue' },
  qc_passed: { label: 'QC passed', tone: 'green' },
  qc_failed: { label: 'QC failed', tone: 'red' },
  closed: { label: 'Closed', tone: 'muted' },
  cancelled: { label: 'Cancelled', tone: 'muted' },
}
