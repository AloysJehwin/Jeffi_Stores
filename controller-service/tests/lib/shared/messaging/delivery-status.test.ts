import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ query: vi.fn(), tick: vi.fn(), team: vi.fn(), outreach: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ query: (...a: unknown[]) => h.query(...a) }))
vi.mock('@/lib/support/messages', () => ({ setStatusByProviderSid: (...a: unknown[]) => h.tick(...a) }))
vi.mock('@controller/lib/team-whatsapp/status', () => ({ applyTeamWaStatus: (...a: unknown[]) => h.team(...a) }))
vi.mock('@controller/lib/outreach/delivery', () => ({ noteOutreachDelivery: (...a: unknown[]) => h.outreach(...a) }))

import { applyDeliveryStatus } from '@controller/lib/shared/messaging/delivery-status'

beforeEach(() => {
  vi.clearAllMocks()
  h.query.mockResolvedValue({ rows: [] })
  h.tick.mockResolvedValue(true)
  h.team.mockResolvedValue(undefined)
  h.outreach.mockResolvedValue(undefined)
})

describe('a delivery receipt and outreach messages', () => {
  it('hands every receipt to the outreach side, a failure with its provider words', async () => {
    await applyDeliveryStatus({ providerSid: 'wamid.TEST1', status: 'FAILED', provider: 'meta', error: 'Error 63003' })
    expect(h.outreach).toHaveBeenCalledWith({ providerSid: 'wamid.TEST1', status: 'failed', error: 'Error 63003' })
    await applyDeliveryStatus({ providerSid: 'wamid.TEST2', status: 'delivered', provider: 'aws' })
    expect(h.outreach).toHaveBeenLastCalledWith({ providerSid: 'wamid.TEST2', status: 'delivered', error: null })
  })

  it('an outreach fault never stops the webhook: the chat tick and the Team WhatsApp status still go on', async () => {
    h.outreach.mockRejectedValueOnce(new Error('db down'))
    await expect(applyDeliveryStatus({ providerSid: 'wamid.TEST3', status: 'undelivered', provider: 'twilio', error: 'Error 30003' })).resolves.toBeUndefined()
    expect(h.tick).toHaveBeenCalledWith('wamid.TEST3', 'failed', 'Error 30003')
    expect(h.team).toHaveBeenCalledWith('wamid.TEST3', 'undelivered', 'Error 30003')
    h.outreach.mockImplementationOnce(() => {
      throw new Error('boom')
    })
    await expect(applyDeliveryStatus({ providerSid: 'wamid.TEST4', status: 'failed', provider: 'meta' })).resolves.toBeUndefined()
    expect(h.team).toHaveBeenLastCalledWith('wamid.TEST4', 'failed', undefined)
  })
})
