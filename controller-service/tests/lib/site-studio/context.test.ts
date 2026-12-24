import { describe, it, expect, vi } from 'vitest'

// What the sign-up already knows, as the studio's answers keep it.

vi.mock('server-only', () => ({}))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: vi.fn(), getDraft: vi.fn() }))
vi.mock('@controller/lib/site-studio/sessions', () => ({ getStudioSessionById: vi.fn() }))

import { studioStoreAnswers, studioStoreContextFrom } from '@controller/lib/site-studio/context'

const answers = (data: Record<string, unknown>) => studioStoreAnswers(studioStoreContextFrom({ displayName: 'Lens', ...data })) as { country?: string; contact?: { address?: string } }

describe('studioStoreAnswers', () => {
  it("names a store's country outside India and writes its address the way that country does", () => {
    const a = answers({ region: { country: 'DE' }, contact: { address: 'Invalidenstraße 1', city: 'Berlin', pincode: '10115' } })
    expect(a.country).toBe('DE')
    expect(a.contact?.address).toBe('Invalidenstraße 1, 10115 Berlin, Germany')
  })

  it('names none in India, whose address reads as before', () => {
    const a = answers({ contact: { address: '12 MG Road', city: 'Chennai', state: 'Tamil Nadu', pincode: '600001' } })
    expect(a).not.toHaveProperty('country')
    expect(a.contact?.address).toBe('12 MG Road, Chennai, Tamil Nadu 600001')
  })
})
