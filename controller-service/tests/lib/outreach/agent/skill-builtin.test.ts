import { describe, it, expect, vi } from 'vitest'

vi.mock('@controller/lib/outreach/agent/catalog', async () => await import('./skill-fake-catalog'))

import { BUILTIN_SKILLS, DEFAULT_SKILL_SLUG } from '@controller/lib/outreach/agent/skill/builtin'
import { LEAD_AGENT_SKILLS } from '@controller/lib/outreach/agent/skill/lead-agents'
import { LIBRARY_SKILLS } from '@controller/lib/outreach/agent/skill/library'
import { OWNER_SKILLS } from '@controller/lib/outreach/agent/skill/owner-library'
import { SHOPPER_SKILLS, shopperSkill } from '@controller/lib/outreach/agent/skill/shopper-library'
import { parseSkill } from '@controller/lib/outreach/agent/skill/parse'
import { validateSkill } from '@controller/lib/outreach/agent/skill/validate'
import { PERSONA_NAMES, SCRIPT_VERSION } from '@controller/lib/outreach/prompt'
import { LANGUAGES } from '@controller/lib/outreach/types'
import { manifestTool } from '@controller/lib/outreach/agent/tool-manifest'
import { renderSystemPrompt } from '@controller/lib/outreach/agent/skill/render'
import type { AgentChannel, RenderContext } from '@controller/lib/outreach/agent/types'

const get = (slug: string) => [...BUILTIN_SKILLS, ...SHOPPER_SKILLS].find(b => b.slug === slug)!
// Lead and shopper library agents together: the shopper ones are parked but keep every library rule.
// The library rules apply to agents written for the library, not to the three original shopper agents parked beside them.
const ORIGINALS = new Set(['post-order-review', 'cod-confirmation', 'abandoned-checkout'])
const ALL_LIBRARY = [...LIBRARY_SKILLS, ...SHOPPER_SKILLS.filter(b => !ORIGINALS.has(b.slug))]

describe('builtin skills', () => {
  it('ships the default, two Showcase templates, the modular lead agents, the lead library and the owner agents', () => {
    expect(DEFAULT_SKILL_SLUG).toBe('showcase-offer')
    expect(BUILTIN_SKILLS.map(b => b.slug)).toEqual(['showcase-offer', 'showcase-two-call', 'showcase-whatsapp-only', ...LEAD_AGENT_SKILLS.map(l => l.slug), ...LIBRARY_SKILLS.map(l => l.slug), ...OWNER_SKILLS.map(l => l.slug)])
    expect(BUILTIN_SKILLS.slice(0, 3).map(b => b.audience)).toEqual(['lead', 'lead', 'lead'])
    expect(new Set(BUILTIN_SKILLS.map(b => b.slug)).size).toBe(BUILTIN_SKILLS.length)
  })

  it('has no shopper agents: they are parked in shopper-library.ts', () => {
    expect(BUILTIN_SKILLS.filter(b => b.audience === 'shopper')).toEqual([])
    expect(SHOPPER_SKILLS.map(b => b.slug)).toEqual(['post-order-review', 'cod-confirmation', 'abandoned-checkout', 'customer-support', 'payment-reminder', 'delivery-address-check', 'feedback-nps', 'win-back', 'shopping-assistant', 'reorder-reminder'])
    expect(SHOPPER_SKILLS.every(b => b.audience === 'shopper')).toBe(true)
    const live = new Set(BUILTIN_SKILLS.map(b => b.slug))
    expect(SHOPPER_SKILLS.filter(b => live.has(b.slug))).toEqual([])
    expect(shopperSkill('win-back')).toBe(SHOPPER_SKILLS.find(b => b.slug === 'win-back'))
    expect(shopperSkill('showcase-offer')).toBeUndefined()
  })

  it.each([...BUILTIN_SKILLS, ...SHOPPER_SKILLS].map(b => [b.slug, b] as const))('%s validates with no errors, and its listing matches its frontmatter', (_slug, b) => {
    const v = validateSkill(b.content, { builtin: true })
    expect(v.issues.filter(i => i.level === 'error')).toEqual([])
    expect(v.ok).toBe(true)
    expect(v.skill!.meta).toMatchObject({ name: b.slug, title: b.title, description: b.description })
    expect(v.tools.every(t => t.known)).toBe(true)
    // no backticks or template residue in the Markdown
    expect(b.content).not.toMatch(/`|\$\{/)
  })

  it('the default is today\'s flow: one call, 11 voice tools, 3 WhatsApp tools, no follow-up, the code personas and script version', () => {
    const s = parseSkill(get('showcase-offer').content, { builtin: true }).skill!
    expect(s.meta.flow).toBe('one_call')
    expect(s.meta.channels).toEqual(['voice', 'whatsapp'])
    expect(s.meta.languages).toEqual([...LANGUAGES])
    expect(s.meta.persona).toEqual(PERSONA_NAMES)
    expect(s.meta.scriptVersion).toBe(SCRIPT_VERSION)
    expect(s.meta.tools.voice).toEqual(['recordConsent', 'startPreview', 'addDetails', 'setAccountEmail', 'requestChange', 'publishSite', 'scheduleCallback', 'markOutcome', 'endCall', 'optOut', 'switchLanguage'])
    expect(s.meta.tools.whatsapp).toEqual(['addDetails', 'setAccountEmail', 'requestChange', 'usePicture', 'optOut'])
    expect(s.meta.tools.follow_up).toEqual([])
    expect(s.sections.follow_up).toBeUndefined()
    expect(s.preamble).toBe('')
  })

  it('the two-call template books a second call, has a follow-up and caps agent calls at 2', () => {
    const v = validateSkill(get('showcase-two-call').content, { builtin: true })
    const s = v.skill!
    expect(s.meta.flow).toBe('two_call')
    expect(s.meta.limits).toEqual({ maxAgentCalls: 2 })
    expect(s.sections.voice).toContain('scheduleCallback')
    expect(s.sections.follow_up).toContain('details_needed')
    expect(s.meta.scriptVersion).toBeNull()
    expect(v.issues.filter(i => i.level === 'warning').map(i => i.code)).not.toContain('limit_clamped')
  })

  it('the WhatsApp-only template has no voice and a kickoff follow-up that starts the preview', () => {
    const s = parseSkill(get('showcase-whatsapp-only').content, { builtin: true }).skill!
    expect(s.meta.flow).toBe('whatsapp_only')
    expect(s.meta.channels).toEqual(['whatsapp'])
    expect(s.sections.voice).toBeUndefined()
    expect(s.meta.tools.follow_up).toContain('startPreview')
    expect(s.sections.follow_up).toContain('startPreview')
    expect(s.sections.whatsapp).toContain('publishSite')
  })
})

const REQUIRED = {
  'lead-qualifier': ['lead', ['voice', 'whatsapp']],
  'callback-booking': ['lead', ['voice', 'whatsapp']],
  'customer-support': ['shopper', ['whatsapp']],
  'payment-reminder': ['shopper', ['voice', 'whatsapp']],
  'delivery-address-check': ['shopper', ['voice', 'whatsapp']],
  'feedback-nps': ['shopper', ['whatsapp']],
  'win-back': ['shopper', ['whatsapp']],
  'shopping-assistant': ['shopper', ['whatsapp']],
  'store-onboarding-coach': ['lead', ['whatsapp']],
} as const

const ctxFor = (channel: AgentChannel, audience: 'lead' | 'shopper' | 'owner'): RenderContext => ({
  channel,
  language: 'en',
  personaName: 'Priya',
  business: 'Ravi Stores',
  owner: 'Ravi',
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
  audience,
  inputs: { customer_name: 'Asha' },
  refs: { order: { number: '1042', itemsShort: 'Drill set', status: 'placed', total: '₹1,299', deliveredAt: null, placedAt: '2026-12-02T05:00:00Z' } } as unknown as RenderContext['refs'],
})

describe('library agents', () => {
  it('includes the everyday agents with the right audience and channels', () => {
    for (const [slug, [audience, channels]] of Object.entries(REQUIRED)) {
      const b = get(slug)
      expect(b, slug).toBeTruthy()
      expect(b.audience).toBe(audience)
      const meta = validateSkill(b.content, { builtin: true }).skill!.meta
      expect(meta.audience).toBe(audience)
      expect(meta.channels, slug).toEqual(channels)
    }
  })

  it.each(ALL_LIBRARY.map(b => [b.slug, b] as const))('%s: no warnings, every tool exists on the channel it is listed for, inputs fit the audience', (_slug, b) => {
    const v = validateSkill(b.content, { builtin: true })
    expect(v.issues).toEqual([])
    const { meta } = v.skill!
    for (const ch of ['voice', 'whatsapp', 'follow_up'] as const) {
      for (const n of meta.tools[ch]) expect(manifestTool(n)?.channels, `${n} on ${ch}`).toContain(ch)
    }
    const contacts = Object.values(meta.inputs).filter(i => i.role === 'contact')
    if (b.audience === 'shopper') {
      expect(contacts).toHaveLength(1)
      expect(meta.tools.whatsapp.concat(meta.tools.voice)).toContain('setOutcome')
      expect(meta.outcomes.length).toBeGreaterThan(0)
    } else {
      expect(Object.keys(meta.inputs)).toEqual([])
    }
    // the compliance rules every agent carries
    const text = b.content
    expect(text).toMatch(/optOut|opted out|opt out|stop messages/i)
    expect(text).toMatch(/returned ok/)
  })

  it('voice agents keep the IST calling window and a way to end the call', () => {
    for (const b of ALL_LIBRARY) {
      const s = validateSkill(b.content, { builtin: true }).skill!
      if (!s.meta.channels.includes('voice')) continue
      expect(s.sections.voice).toContain('10:00 and 20:30')
      expect(s.meta.tools.voice.some(n => ['markOutcome', 'setOutcome', 'endCall'].includes(n))).toBe(true)
    }
  })

  it('whatsapp consent is asked before a WhatsApp send on the voice channel', () => {
    for (const slug of ['lead-qualifier', 'callback-booking', 'reorder-reminder']) {
      const s = validateSkill(get(slug).content, { builtin: true }).skill!
      expect(s.sections.voice, slug).toContain('recordConsent')
      expect(s.meta.tools.voice).toContain('recordConsent')
    }
  })

  it('trigger agents declare a dedupe input and only inputs their event supplies', () => {
    const t = (slug: string) => validateSkill(get(slug).content, { builtin: true }).skill!.meta.trigger
    expect(t('payment-reminder')).toMatchObject({ event: 'payment.failed', dedupe: 'order_number' })
    expect(t('delivery-address-check')).toMatchObject({ event: 'order.placed', dedupe: 'order_number' })
    expect(t('reorder-reminder')).toMatchObject({ event: 'order.delivered', dedupe: 'order_number' })
  })

  it('every library agent renders each channel it has, with no placeholder left over', () => {
    for (const b of ALL_LIBRARY) {
      const s = validateSkill(b.content, { builtin: true }).skill!
      for (const ch of s.meta.channels) {
        const out = renderSystemPrompt(s, ctxFor(ch, b.audience))
        expect(out, `${b.slug} ${ch}`).not.toMatch(/\{\{/)
        expect(out.length).toBeGreaterThan(200)
      }
    }
  })
})
