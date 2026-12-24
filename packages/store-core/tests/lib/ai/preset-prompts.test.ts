import { describe, it, expect, vi } from 'vitest'

vi.mock('@/lib/tenant-registry/shared', () => ({ controlPlanePool: vi.fn() }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ resolveTenantId: vi.fn() }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: vi.fn() }))

import { DEFAULT_PRESETS, presetAbroad } from '@/lib/ai/preset-prompts'

describe('presetAbroad', () => {
  it("leaves India's homes and festivals out of every default", () => {
    for (const p of DEFAULT_PRESETS.map(presetAbroad)) expect(p.prompt).not.toMatch(/India|diyas|marigold/)
  })

  it('keeps the rest of the prompt and its placeholders', () => {
    const lifestyle = DEFAULT_PRESETS.find(p => p.scenario === 'lifestyle')!
    expect(presetAbroad(lifestyle).prompt).toBe(lifestyle.prompt.replace('modern Indian home', 'modern home'))
    expect(presetAbroad(DEFAULT_PRESETS.find(p => p.scenario === 'festive')!).prompt).toContain('{productName}')
  })
})
