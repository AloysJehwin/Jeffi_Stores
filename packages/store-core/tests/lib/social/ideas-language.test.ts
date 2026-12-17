import { describe, it, expect, vi, beforeEach } from 'vitest'

const ai = vi.hoisted(() => ({ aiChat: vi.fn() }))
vi.mock('@/lib/shared/ai-client', () => ai)
vi.mock('@/lib/auth/plan-gate', () => ({ currentTenantPlanGate: vi.fn().mockResolvedValue({ allowed: true }) }))
vi.mock('@/lib/auth/ai-scope', () => ({ AI_ADMIN_SCOPE: 'x' }))

import { suggestPostIdeas } from '@/lib/social/ideas'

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
