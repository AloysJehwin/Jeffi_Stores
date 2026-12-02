import { describe, it, expect, vi } from 'vitest'

vi.mock('@controller/lib/outreach/agent/catalog', async () => await import('./skill-fake-catalog'))

import { OWNER_SKILLS } from '@controller/lib/outreach/agent/skill/owner-library'
import { validateSkill } from '@controller/lib/outreach/agent/skill/validate'
import { renderSystemPrompt } from '@controller/lib/outreach/agent/skill/render'
import { manifestTool } from '@controller/lib/outreach/agent/tool-manifest'
import { SCRIPT_VERSION } from '@controller/lib/outreach/prompt'
import type { RenderContext } from '@controller/lib/outreach/agent/types'

const SLUGS = [
  'owner-onboarding-coach',
  'owner-kyb-followup',
  'owner-trial-conversion',
  'owner-wallet-topup',
  'owner-whatsapp-link-helper',
  'owner-domain-helper',
  'owner-store-reactivation',
  'owner-support-desk',
]

const ctx = (channel: RenderContext['channel']): RenderContext => ({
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
  audience: 'owner',
})

const get = (slug: string) => OWNER_SKILLS.find(s => s.slug === slug)!

describe('owner agents', () => {
  it('ships the eight agents for the owner audience', () => {
    expect(OWNER_SKILLS.map(s => s.slug)).toEqual(SLUGS)
    expect(new Set(OWNER_SKILLS.map(s => s.slug)).size).toBe(SLUGS.length)
    expect(OWNER_SKILLS.every(s => s.audience === 'owner')).toBe(true)
  })

  it.each(OWNER_SKILLS.map(s => [s.slug, s] as const))('%s validates with zero issues and its listing matches its front matter', (_slug, s) => {
    const v = validateSkill(s.content, { builtin: true })
    expect(v.issues).toEqual([])
    expect(v.ok).toBe(true)
    expect(v.skill!.meta).toMatchObject({ name: s.slug, title: s.title, description: s.description, audience: 'owner' })
    expect(v.tools.every(t => t.known)).toBe(true)
    expect(s.content).not.toMatch(/`|\$\{/)
    // The owner's phone is the contact a job reaches; the store comes from the owner contact.
    expect(v.skill!.meta.inputs).toMatchObject({ owner_phone: { type: 'phone', required: true, role: 'contact' }, owner_name: { role: 'name' }, tenant_id: { type: 'text' } })
  })

  it.each(OWNER_SKILLS.map(s => [s.slug, s] as const))('%s: every tool exists on the channel it is listed for', (_slug, s) => {
    const { meta } = validateSkill(s.content, { builtin: true }).skill!
    for (const ch of ['voice', 'whatsapp', 'follow_up'] as const) {
      for (const n of meta.tools[ch]) expect(manifestTool(n)?.channels, `${n} on ${ch}`).toContain(ch)
    }
  })

  it.each(OWNER_SKILLS.map(s => [s.slug, s] as const))('%s renders every channel it has with no placeholder left over', (_slug, s) => {
    const skill = validateSkill(s.content, { builtin: true }).skill!
    expect(skill.meta.channels.length).toBeGreaterThan(0)
    for (const ch of skill.meta.channels) {
      const out = renderSystemPrompt(skill, ctx(ch))
      expect(out, `${s.slug} ${ch}`).not.toMatch(/\{\{/)
      expect(out.length).toBeGreaterThan(200)
    }
  })

  it('carries the compliance rules: opt-out at once, nothing claimed without ok, no invented prices', () => {
    for (const s of OWNER_SKILLS) {
      expect(s.content, s.slug).toMatch(/optOut/)
      expect(s.content, s.slug).toMatch(/returned ok/)
      expect(s.content, s.slug).toMatch(/at once and nothing else/)
    }
    const trial = validateSkill(get('owner-trial-conversion').content, { builtin: true }).skill!
    expect(trial.meta.tools.whatsapp).toContain('getPlanOptions')
    expect(get('owner-trial-conversion').content).toMatch(/never invent a price/i)
  })

  it('voice agents keep the IST calling window, a way to end the call and consent before a WhatsApp send', () => {
    const voice = OWNER_SKILLS.filter(s => validateSkill(s.content, { builtin: true }).skill!.meta.channels.includes('voice'))
    expect(voice.map(s => s.slug)).toEqual(['owner-onboarding-coach', 'owner-kyb-followup', 'owner-trial-conversion', 'owner-store-reactivation'])
    for (const s of voice) {
      const sk = validateSkill(s.content, { builtin: true }).skill!
      expect(sk.meta.flow).toBe('one_call')
      expect(sk.sections.voice, s.slug).toContain('09:30 and 20:30')
      expect(sk.meta.tools.voice.some(n => ['markOutcome', 'endCall', 'scheduleCallback'].includes(n))).toBe(true)
      expect(sk.meta.tools.voice, s.slug).toContain('recordConsent')
      expect(sk.sections.voice, s.slug).toContain('recordConsent')
    }
  })

  it('WhatsApp-only agents have no voice section and a follow-up that can send', () => {
    for (const slug of ['owner-wallet-topup', 'owner-whatsapp-link-helper', 'owner-domain-helper', 'owner-support-desk']) {
      const sk = validateSkill(get(slug).content, { builtin: true }).skill!
      expect(sk.meta.flow, slug).toBe('whatsapp_only')
      expect(sk.sections.voice, slug).toBeUndefined()
      expect(sk.meta.tools.follow_up.some(n => manifestTool(n)?.effect === 'send'), slug).toBe(true)
    }
  })

  it('the WhatsApp link helper carries the Edit settings tip and the support desk can open a ticket and hand off', () => {
    expect(get('owner-whatsapp-link-helper').content).toContain('Edit settings')
    const desk = validateSkill(get('owner-support-desk').content, { builtin: true }).skill!
    expect(desk.meta.tools.whatsapp).toEqual(expect.arrayContaining(['createOwnerTicket', 'handOff', 'getStoreStatus', 'getWalletStatus', 'getKybStatus', 'getPlanOptions']))
  })

  it('no agent asks for secrets or document numbers in chat', () => {
    for (const s of OWNER_SKILLS) expect(s.content, s.slug).not.toMatch(/ask (?:them )?for (?:their )?(?:password|otp|card number)/i)
    expect(get('owner-kyb-followup').content).toMatch(/Never ask them to type or send a full ID/)
    expect(get('owner-wallet-topup').content).toMatch(/never ask for card, UPI, bank or OTP details/i)
  })
})
