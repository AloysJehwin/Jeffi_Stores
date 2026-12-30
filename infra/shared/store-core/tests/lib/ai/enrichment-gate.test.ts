import { describe, it, expect, vi } from 'vitest'

const { on } = vi.hoisted(() => ({ on: vi.fn() }))
vi.mock('server-only', () => ({}))
vi.mock('@/lib/ai/enrichment', async orig => ({ ...(await orig<typeof import('@/lib/ai/enrichment')>()), enrichmentOn: on }))

import { refuseWhenEnrichmentOff, enrichmentStatus } from '@/lib/ai/enrichment-gate'

describe('enrichment gate', () => {
  it('answers 403 enrichment_off while off, and nothing while on', async () => {
    on.mockResolvedValueOnce(false)
    const res = await refuseWhenEnrichmentOff('t-1')
    expect(res?.status).toBe(403)
    expect((await res!.json()).code).toBe('enrichment_off')
    expect(on).toHaveBeenCalledWith('t-1')
    on.mockResolvedValueOnce(true)
    expect(await refuseWhenEnrichmentOff()).toBeNull()
  })

  it('reports the switch for the buttons', async () => {
    on.mockResolvedValueOnce(true)
    expect(await (await enrichmentStatus()).json()).toEqual({ enabled: true })
  })
})
