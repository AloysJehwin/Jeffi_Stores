import { describe, it, expect, vi, beforeEach } from 'vitest'

const ai = vi.hoisted(() => ({ aiChat: vi.fn() }))
vi.mock('@/lib/shared/ai-client', () => ai)
vi.mock('@/lib/auth/plan-gate', () => ({ currentTenantPlanGate: vi.fn().mockResolvedValue({ allowed: true }) }))
vi.mock('@/lib/auth/ai-scope', () => ({ AI_ADMIN_SCOPE: 'x' }))
const store = vi.hoisted(() => ({ country: 'IN' }))
vi.mock('@/lib/catalog/brand', () => ({ storeDescriptorForPrompt: vi.fn(async () => 'Acme Tools') }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: vi.fn(async () => ({ country: store.country })) }))

import { socialAbout, suggestPostIdeas } from '@/lib/social/ideas'
import { suggestHashtags } from '@/lib/social/hashtags'

beforeEach(() => ai.aiChat.mockResolvedValue({ content: '{"ideas":[{"caption":"नमस्ते","hashtags":["JeffiCommerce","स्टोर"]}]}' }))

describe('suggestPostIdeas language', () => {
  it('asks for a native post in the chosen language', async () => {
    const ideas = await suggestPostIdeas({ about: 'Jeffi', language: 'hi', count: 1 })
    const system = ai.aiChat.mock.calls[0][0].messages[0].content as string
    expect(system).toContain('natively in Hindi')
    expect(system).toContain('1-2 English')
    expect(ideas[0].hashtags).toEqual(['#jeffi' + 'commerce', '#स्टोर'])
  })

  it('adds nothing for English', async () => {
    await suggestPostIdeas({ about: 'Jeffi', count: 1 })
    expect(ai.aiChat.mock.calls[0][0].messages[0].content).not.toContain('LANGUAGE')
  })
})

describe('who is posting', () => {
  it('places the store in its own country', async () => {
    store.country = 'IN'
    expect(await socialAbout(false)).toBe('Acme Tools, a store in India')
    store.country = 'DE'
    expect(await socialAbout(false)).toBe('Acme Tools, a store in Germany')
    ai.aiChat.mockResolvedValueOnce({ content: '{"hashtags":["werkzeug"]}' })
    await suggestHashtags('Bohrmaschine', 5)
    expect(ai.aiChat.mock.calls.at(-1)![0].messages[0].content).toContain('hashtags for Acme Tools, a store in Germany.')
    store.country = 'IN'
  })
})
