// @vitest-environment node
import { describe, it, expect, vi } from 'vitest'

const h = vi.hoisted(() => ({ place: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/nodes/voice', () => ({ callPlace: { execute: (...a: unknown[]) => h.place(...a), resume: vi.fn(), gaveUp: vi.fn() } }))
vi.mock('@controller/lib/outreach/workflows/nodes/inbound', () => ({ callAnswer: { execute: vi.fn(), resume: vi.fn() } }))
vi.mock('@controller/lib/outreach/workflows/nodes/structured', () => ({ callOutput: vi.fn(), outcomeValues: () => [], structuredOf: () => null }))
vi.mock('@controller/lib/outreach/call-flags', () => ({ saveCallFlags: vi.fn() }))

import { phoneCall } from '@controller/lib/outreach/workflows/nodes/phone-call'

describe('Phone Call', () => {
  it('passes the call step its quiet end through (a number not cleared for an advertising call), not as a failed call', async () => {
    const end = { kind: 'end', outcome: 'dnd_unchecked', output: { reason: 'Not called' }, result: { reason: 'Not called' } }
    h.place.mockResolvedValue(end)
    const ctx = { config: { operation: 'place' }, node: { id: 'call' }, graph: { nodes: [{ id: 'call', type: 'phone_call', config: {} }], edges: [] } } as any
    expect(await phoneCall.execute(ctx)).toBe(end)
  })
})
