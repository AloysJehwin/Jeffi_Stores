import { describe, it, expect, vi } from 'vitest'

vi.mock('@controller/lib/outreach/agent/catalog', async () => await import('./skill-fake-catalog'))

import { parseSkill } from '@controller/lib/outreach/agent/skill/parse'
import { renderSystemPrompt } from '@controller/lib/outreach/agent/skill/render'
import type { RenderContext } from '@controller/lib/outreach/agent/types'
import { PERSONA_NAMES, SCRIPT_VERSION } from '@controller/lib/outreach/prompt'

const SKILL = parseSkill('---\nname: trial-coach\naudience: owner\n---\nHelp the owner finish setup.\n\n## Voice\nCall script.\n\n## WhatsApp\nChat script.\n\n## Follow-up\nDecide the next step.').skill!

const ctx = (over: Partial<RenderContext> = {}): RenderContext => ({
  channel: 'whatsapp',
  language: 'en',
  personaName: PERSONA_NAMES.en,
  business: 'Asha Saris',
  owner: 'Asha',
  category: null,
  city: null,
  status: 'interested',
  now: new Date('2026-12-02T06:00:00Z'),
  continuing: false,
  consentWhatsApp: true,
  previewStarted: false,
  published: false,
  known: {},
  scriptVersion: SCRIPT_VERSION,
  audience: 'owner',
  ...over,
})

describe('an owner skill', () => {
  it.each(['voice', 'whatsapp', 'follow_up'] as const)('%s: the platform team of Jeffi Stores speaking to the owner of their store', channel => {
    const p = renderSystemPrompt(SKILL, ctx({ channel }))
    expect(p).toContain('the platform team of Jeffi Stores')
    expect(p).toContain('the owner of "Asha Saris" on Jeffi Stores')
  })

  it.each(['voice', 'whatsapp', 'follow_up'] as const)('%s: carries none of the Showcase lead framing', channel => {
    const p = renderSystemPrompt(SKILL, ctx({ channel }))
    expect(p).not.toContain('builds websites for small businesses')
    expect(p).not.toContain('Preview site')
    expect(p).not.toContain('Details already collected')
  })

  it('has its own safety rules: no invented store facts, no credentials, STOP means optOut', () => {
    const p = renderSystemPrompt(SKILL, ctx())
    expect(p).toContain('Never invent facts about their store, plan, wallet or prices')
    expect(p).toContain('Never ask for passwords, OTPs or card details')
    expect(p).toContain('call optOut at once')
    expect(p).toContain('Never claim to be human')
  })

  it('shows the consent line and the window, and the skill text', () => {
    const p = renderSystemPrompt(SKILL, ctx({ windowOpen: true }))
    expect(p).toContain('WhatsApp consent: already given')
    expect(p).toContain('WhatsApp window: open')
    expect(p).toContain('Chat script.')
  })

  it('a lead skill is untouched by the owner framing', () => {
    const lead = parseSkill('---\nname: l\n---\n## WhatsApp\nHi.').skill!
    const p = renderSystemPrompt(lead, ctx({ audience: undefined }))
    expect(p).toContain('You are the WhatsApp assistant of Jeffi Stores, chatting with')
    expect(p).not.toContain('platform team')
  })
})
