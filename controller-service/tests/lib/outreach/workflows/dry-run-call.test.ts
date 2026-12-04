import { describe, it, expect, vi } from 'vitest'

const m = vi.hoisted(() => ({ callContext: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/nodes/shared', () => ({ callContext: m.callContext }))
vi.mock('@controller/lib/outreach/workflows/nodes/channels', () => ({ buttonLabels: (v: unknown) => (Array.isArray(v) ? v : []) }))

import { DRY, maskedPhone } from '@controller/lib/outreach/workflows/library/dry'

const ctx = (config: Record<string, unknown>, phone = '') => ({ config, contact: { phone }, node: { id: 'n', type: 'call.place' } }) as never

describe('DRY[call.place]', () => {
  it('shows the masked number, the agent, the facts from the input and the instruction', () => {
    m.callContext.mockReturnValue({ facts: { business_name: 'Sri Ganesh Sweets', google_rating: 4.6 } })
    const out = DRY['call.place'](ctx({ to: '+919000000012', skillId: 'showcase-offer', instruction: 'Ask about the menu', language: 'ta' }))
    expect(out).toEqual({
      channel: 'voice',
      to: `${'•'.repeat(9)}0012`,
      agent: 'showcase-offer',
      context: { business_name: 'Sri Ganesh Sweets', google_rating: 4.6 },
      instruction: 'Ask about the menu',
      language: 'ta',
    })
  })

  it('prefers the recipient phone over `to`, and leaves out an empty instruction and language', () => {
    m.callContext.mockReturnValue({ facts: {} })
    const out = DRY['call.place'](ctx({ to: '+919000000012', skillId: 'a1', instruction: '', language: '' }, '+919111111111'))
    expect(out.to).toBe(maskedPhone('+919111111111'))
    expect(out.instruction).toBeUndefined()
    expect(out.language).toBeUndefined()
  })

  it('masks nothing for an empty number', () => {
    m.callContext.mockReturnValue({ facts: {} })
    expect(DRY['call.place'](ctx({ skillId: 'a1' })).to).toBeNull()
  })
})
