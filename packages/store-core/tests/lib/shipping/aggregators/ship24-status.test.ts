import { describe, it, expect } from 'vitest'
import { mapShip24Event } from '@/lib/shipping/aggregators/ship24-status'

const m = (statusMilestone: string | null, statusCode: string | null = null) => mapShip24Event({ statusMilestone, statusCode })

describe('Ship24 statuses', () => {
  it('maps the milestones to our statuses', () => {
    expect(m('info_received')?.status).toBe('created')
    expect(m('in_transit', 'transit_handover')?.status).toBe('picked_up')
    expect(m('in_transit')?.status).toBe('in_transit')
    expect(m('out_for_delivery')?.status).toBe('out_for_delivery')
    expect(m('failed_attempt')?.status).toBe('delivery_attempted')
    expect(m('available_for_pickup')?.status).toBe('in_transit')
    expect(m('delivered', 'delivery_delivered')?.status).toBe('delivered')
    expect(m('pending')).toBeNull()
    expect(m(null)).toBeNull()
  })

  it('makes an exception a note for staff, not a status', () => {
    expect(m('in_transit', 'customs_exception')).toEqual({ status: null, needsAttention: true })
    expect(m('exception', 'exception_lost')).toEqual({ status: null, needsAttention: true })
    expect(m('exception')).toEqual({ status: null, needsAttention: true })
  })
})
