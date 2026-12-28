import { describe, it, expect, vi } from 'vitest'

vi.mock('@controller/lib/outreach/agent/catalog', async () => await import('./skill-fake-catalog'))

import { BUILTIN_SKILLS, DEFAULT_SKILL_SLUG } from '@controller/lib/outreach/agent/skill/builtin'
import { LEAD_AGENT_SKILLS } from '@controller/lib/outreach/agent/skill/lead-agents'
import { MODULES, MODULE_NAMES, moduleBlocks, moduleByName, moduleIssues, moduleKey, moduleTools } from '@controller/lib/outreach/agent/skill/modules'
import { parseSkill } from '@controller/lib/outreach/agent/skill/parse'
import { PLACEHOLDERS, renderSystemPrompt } from '@controller/lib/outreach/agent/skill/render'
import { deniesAiInstruction, validateSkill } from '@controller/lib/outreach/agent/skill/validate'
import { manifestTool } from '@controller/lib/outreach/agent/tool-manifest'
import { CHANNELS, type AgentChannel, type RenderContext } from '@controller/lib/outreach/agent/types'
import { PERSONA_NAMES, SCRIPT_VERSION } from '@controller/lib/outreach/prompt'
import { legacySystemPrompt } from './legacy-prompt'
import { ABOUT_US_HEADING } from '@controller/lib/outreach/about-us'

const NOW = new Date('2026-12-02T06:00:00Z')
const ctx = (over: Partial<RenderContext> = {}): RenderContext => ({
  channel: 'voice',
  language: 'en',
  personaName: PERSONA_NAMES.en,
  business: 'Ravi Stores',
  owner: 'Ravi',
  category: 'Sweet shop',
  city: 'Madurai',
  status: 'interested',
  now: NOW,
  continuing: false,
  consentWhatsApp: false,
  previewStarted: false,
  published: false,
  known: {},
  scriptVersion: SCRIPT_VERSION,
  ...over,
})
const raw = (fm: string, body = '') => `---\nname: demo\n${fm}\n---\n${body}`
const codes = (r: { issues: { code: string }[] }) => r.issues.map(i => i.code)

describe('the module library', () => {
  it('has the fourteen lead modules, each with a name that matches its file and a unique name', () => {
    expect(MODULE_NAMES).toEqual(['greeting', 'identity', 'consent', 'discovery', 'qualify', 'pitch', 'objections', 'details', 'preview', 'changes', 'publish', 'claim', 'callback', 'wrap_up'])
    expect(new Set(MODULE_NAMES).size).toBe(MODULES.length)
    for (const m of MODULES) expect(moduleByName(m.name)).toBe(m)
    expect(moduleByName('nope')).toBeUndefined()
  })

  it.each(MODULES.map(m => [m.name, m] as const))('%s: text per channel, tools that exist on the channel they are listed for, known placeholders, no AI denial', (_n, m) => {
    const channels = Object.keys(m.text) as AgentChannel[]
    expect(channels.length).toBeGreaterThan(0)
    expect(m.reads.length).toBeGreaterThan(0)
    expect(m.done).toBeTruthy()
    for (const ch of Object.keys(m.tools) as AgentChannel[]) {
      expect(channels, `${m.name} lists tools for ${ch} but has no text for it`).toContain(ch)
      for (const t of m.tools[ch]!) expect(manifestTool(t)?.channels, `${t} on ${ch}`).toContain(ch)
    }
    for (const ch of channels) {
      const text = m.text[ch]!
      expect(text).not.toMatch(/`|\$\{/)
      for (const k of text.matchAll(/\{\{\s*([A-Za-z_][\w.-]*)\s*\}\}/g)) expect(PLACEHOLDERS, `{{${k[1]}}} in ${m.name} ${ch}`).toContain(k[1])
      for (const line of text.split('\n')) expect(deniesAiInstruction(line), line).toBe(false)
    }
  })

  it('the module tools only name tools the manifest knows, and the spec modules carry their key tools', () => {
    const tools = (n: string, ch: AgentChannel) => moduleByName(n)!.tools[ch] ?? []
    expect(tools('consent', 'voice')).toContain('recordConsent')
    expect(tools('discovery', 'voice')).toContain('updateLead')
    expect(tools('preview', 'voice')).toContain('startPreview')
    expect(tools('changes', 'whatsapp')).toContain('requestChange')
    expect(tools('publish', 'voice')).toEqual(expect.arrayContaining(['setAccountEmail', 'publishSite']))
    expect(tools('callback', 'voice')).toContain('scheduleCallback')
    expect(tools('wrap_up', 'voice')).toEqual(expect.arrayContaining(['markOutcome', 'logOutcome']))
    expect(tools('claim', 'follow_up')).toContain('sendLink')
    // facts the modules must keep honest
    expect(moduleByName('callback')!.text.voice).toContain('09:30 and 20:30')
    expect(moduleByName('objections')!.text.voice).toMatch(/never guess a number/i)
    expect(moduleByName('greeting')!.text.voice).toContain('{{ai_answer}}')
    expect(moduleByName('greeting')!.text.voice).toMatch(/may be recorded/)
  })

  it('moduleKey reads kebab and camel case as snake case', () => {
    expect(moduleKey(' Wrap-Up ')).toBe('wrap_up')
    expect(moduleKey('wrapUp')).toBe('wrap_up')
    expect(moduleKey('consent')).toBe('consent')
  })

  it('moduleTools unions the modules tools per channel, in module order, only for the channels asked', () => {
    const t = moduleTools(['consent', 'details', 'nope'], ['whatsapp'])
    expect(t.whatsapp).toEqual(['recordConsent', 'addDetails', 'getSiteStatus'])
    expect(t.voice).toEqual([])
    expect(t.follow_up).toEqual([])
    expect(moduleTools(['preview', 'details'], ['voice']).voice).toEqual(['getSiteStatus', 'startPreview', 'addDetails'])
  })
})

describe('parsing modules', () => {
  it('reads the list, normalises names and leaves a plain skill without a modules key', () => {
    const s = parseSkill(raw('channels: [whatsapp]\nmodules: [Wrap-Up, consent]')).skill!
    expect(s.meta.modules).toEqual(['wrap_up', 'consent'])
    const plain = parseSkill(raw('tools: [optOut]', '## Voice\nHi')).skill!
    expect(plain.meta.modules).toBeUndefined()
    expect('modules' in plain.meta).toBe(false)
  })

  it('an unknown module is an error and is dropped from the playbook', () => {
    const r = parseSkill(raw('channels: [whatsapp]\nmodules: [consent, nope]'))
    expect(r.issues).toContainEqual(expect.objectContaining({ level: 'error', code: 'unknown_module' }))
    expect(r.issues.find(i => i.code === 'unknown_module')!.message).toContain('nope')
    expect(r.skill!.meta.modules).toEqual(['consent'])
    expect(codes(validateSkill(raw('channels: [whatsapp]\nmodules: [consent, nope]')))).toContain('unknown_module')
    expect(validateSkill(raw('channels: [whatsapp]\nmodules: [consent, nope]')).ok).toBe(false)
  })

  it('modules must be a list', () => {
    expect(codes(parseSkill(raw('channels: [whatsapp]\nmodules: { a: b }')))).toContain('bad_modules')
  })

  it('the allowed tools are the modules tools plus the skill\'s own, on the channels the skill uses', () => {
    const s = parseSkill(raw('channels: [whatsapp]\nmodules: [consent, details]\ntools:\n  whatsapp: [sendLink, recordConsent]\n  voice: [markOutcome]')).skill!
    expect(s.meta.tools.whatsapp).toEqual(['recordConsent', 'addDetails', 'getSiteStatus', 'sendLink'])
    // the skill does not run on voice, so its modules add nothing there
    expect(s.meta.tools.voice).toEqual(['markOutcome'])
    expect(s.meta.tools.follow_up).toEqual([])
  })

  it('follow_up in channels turns on the follow-up channel for a modular skill, with an empty section', () => {
    const s = parseSkill(raw('channels: [whatsapp, follow_up]\nflow: whatsapp_only\nmodules: [claim]')).skill!
    expect(s.meta.channels).toEqual(['whatsapp'])
    expect(s.sections.follow_up).toBe('')
    expect(s.sections.whatsapp).toBe('')
    expect(s.meta.tools.follow_up).toEqual(['getSiteStatus', 'sendLink', 'scheduleFollowUp', 'logOutcome'])
    expect(s.meta.tools.whatsapp).toEqual(['getSiteStatus', 'sendLink', 'scheduleFollowUp', 'logOutcome'])
  })

  it('does not warn about missing tools for a modular skill', () => {
    expect(codes(parseSkill(raw('channels: [whatsapp]\nmodules: [consent]')))).not.toContain('no_tools')
    expect(codes(parseSkill(raw('channels: [whatsapp]')))).toContain('no_tools')
  })
})

describe('rendering modules', () => {
  const skill = parseSkill(
    raw('channels: [voice, whatsapp]\nmodules: [greeting, identity, consent]', 'Goal line.\n\n## Voice\nOwn voice text.\n\n## WhatsApp\nOwn chat text.')
  ).skill!

  it('puts the modules as numbered steps between the preamble and the skill\'s own section, then the state', () => {
    const p = renderSystemPrompt(skill, ctx())
    expect(p).toContain('Goal line.\n\nHOW YOU TALK')
    expect(p).toContain('THE STEPS, in this order.')
    expect(p).toContain('1. GREETING\n   - The greeting line was already spoken')
    expect(p).toContain('2. IDENTITY\n   - Confirm you are speaking with the right business')
    expect(p).toContain('3. WHATSAPP CONSENT\n   - Before anything is sent on WhatsApp, ask once: "Shall I WhatsApp the link to this number?"')
    const at = (t: string) => p.indexOf(t)
    expect(at('Goal line.')).toBeLessThan(at('1. GREETING'))
    expect(at('1. GREETING')).toBeLessThan(at('2. IDENTITY'))
    expect(at('2. IDENTITY')).toBeLessThan(at('3. WHATSAPP CONSENT'))
    expect(at('3. WHATSAPP CONSENT')).toBeLessThan(at('Own voice text.'))
    expect(at('Own voice text.')).toBeLessThan(at('AT ANY POINT'))
    expect(at('AT ANY POINT')).toBeLessThan(at('WHERE THINGS STAND'))
    expect(p).not.toContain('Own chat text.')
    expect(p).not.toMatch(/\{\{/)
  })

  it('a voice skill with a callback tool gets the IST window rule, and opt-out is always there', () => {
    const p = renderSystemPrompt(skill, ctx())
    expect(p).toContain('call optOut at once and nothing else')
    expect(p).toContain('scheduleCallback with an ISO 8601 time in IST (+05:30) between 09:30 and 20:30')
    const noCallback = parseSkill(raw('channels: [voice]\nmodules: [greeting, consent]\ntools:\n  voice: [endCall]')).skill!
    const q = renderSystemPrompt(noCallback, ctx())
    expect(q).toContain('call optOut at once and nothing else')
    expect(q).not.toContain('between 09:30 and 20:30')
  })

  it('whatsapp: the writing rules, the module text filled, the code safety lines kept', () => {
    const p = renderSystemPrompt(skill, ctx({ channel: 'whatsapp' }))
    expect(p).toContain('HOW YOU WRITE')
    expect(p).toContain('1. GREETING\n   - Your first message says who you are and why you are writing: "I\'m an AI, from Jeffi Stores."')
    expect(p).toContain('writing to Ravi Stores about a free website')
    expect(p).toContain('Own chat text.')
    expect(p).toContain('call optOut at once')
    expect(p).toContain('unless the tool you called returned ok')
    expect(p).not.toMatch(/\{\{/)
  })

  it('follow-up: the modules steps and the no-repeat rule', () => {
    const claim = parseSkill(raw('channels: [whatsapp, follow_up]\nflow: whatsapp_only\nmodules: [claim]')).skill!
    const p = renderSystemPrompt(claim, ctx({ channel: 'follow_up', consentWhatsApp: true, status: 'published' }))
    expect(p).toContain('1. CLAIM\n   - Check getSiteStatus. If the site is live, not claimed')
    expect(p).toContain('Never contact someone who opted out, and never send twice for the same reason.')
    expect(p).toContain('You are not in a conversation')
    expect(p).not.toMatch(/\{\{/)
  })

  it('a module with no text for the channel adds nothing; moduleBlocks is empty then', () => {
    expect(moduleBlocks(['claim'], 'voice', [])).toEqual({ before: '', steps: '', after: '' })
    const claim = parseSkill(raw('channels: [whatsapp]\nflow: whatsapp_only\nmodules: [claim]')).skill!
    expect(renderSystemPrompt(claim, ctx({ channel: 'voice' }))).not.toContain('THE STEPS')
  })

  it('unknown module names are skipped at render time, not thrown on', () => {
    expect(moduleBlocks(['nope', 'consent'], 'whatsapp', []).steps).toContain('1. WHATSAPP CONSENT')
  })

  it('every language renders every module without a leftover placeholder', () => {
    const all = parseSkill(raw('channels: [voice, whatsapp, follow_up]\nmodules: [greeting, identity, consent, discovery, qualify, pitch, objections, details, preview, changes, publish, claim, callback, wrap_up]')).skill
    // the full list is out of order on purpose (claim before callback is fine) but valid text-wise: render only
    for (const language of ['en', 'hi', 'ta', 'te', 'kn', 'ml', 'mr', 'bn', 'gu'] as const) {
      for (const channel of CHANNELS) {
        const out = renderSystemPrompt(all!, ctx({ language, personaName: PERSONA_NAMES[language], channel }))
        expect(out, `${language} ${channel}`).not.toMatch(/\{\{/)
      }
    }
  })
})

describe('validating modules', () => {
  const ALL_VOICE_WA = 'channels: [voice, whatsapp]'

  it('a well-ordered playbook has no issues at all', () => {
    const v = validateSkill(raw(`${ALL_VOICE_WA}\nmodules: [greeting, identity, consent, pitch, preview, details, changes, publish, wrap_up]`))
    expect(v.issues).toEqual([])
    expect(v.ok).toBe(true)
  })

  it('a skill that is only modules may have empty channel sections without a warning', () => {
    const v = validateSkill(raw(`${ALL_VOICE_WA}\nmodules: [identity]`, '## Voice\n\n## WhatsApp\n'))
    expect(codes(v)).not.toContain('empty_section')
    // a plain skill still gets the warning
    expect(codes(validateSkill('---\nname: x\ntools: [markOutcome]\n---\n## Voice\n'))).toContain('empty_section')
  })

  it('an unknown module is an error', () => {
    expect(codes(validateSkill(raw(`${ALL_VOICE_WA}\nmodules: [greeting, wizardry]`)))).toContain('unknown_module')
  })

  it('a module with no text for a channel the skill uses is an error', () => {
    const v = validateSkill(raw('channels: [voice]\nmodules: [claim]'))
    expect(v.issues).toContainEqual(expect.objectContaining({ level: 'error', code: 'module_no_channel' }))
    expect(v.issues.find(i => i.code === 'module_no_channel')!.message).toContain('claim')
    expect(v.ok).toBe(false)
    // the same module is fine on the channels it supports
    expect(codes(validateSkill(raw('channels: [whatsapp, follow_up]\nflow: whatsapp_only\nmodules: [claim]')))).not.toContain('module_no_channel')
    // and follow-up counts as a used channel only when the skill has it
    expect(codes(validateSkill(raw('channels: [voice, whatsapp]\nmodules: [identity]')))).not.toContain('module_no_channel')
    expect(codes(validateSkill(raw('channels: [voice, whatsapp, follow_up]\nmodules: [identity]')))).toContain('module_no_channel')
  })

  it('consent must come before anything that sends on WhatsApp', () => {
    for (const mods of ['preview, consent', 'details, consent', 'publish, consent']) {
      const v = validateSkill(raw(`${ALL_VOICE_WA}\nmodules: [${mods}]`))
      expect(codes(v), mods).toContain('consent_after_send')
      expect(v.ok).toBe(false)
    }
    expect(codes(validateSkill(raw(`${ALL_VOICE_WA}\nmodules: [consent, preview]`)))).not.toContain('consent_after_send')
    // consent is not required to be present: a later agent can rely on the recorded consent
    expect(codes(validateSkill(raw(`${ALL_VOICE_WA}\nmodules: [preview]`)))).not.toContain('consent_after_send')
  })

  it('other order rules: greeting first, wrap-up last, steps after their predecessors, no duplicates', () => {
    const msgs = (fm: string) => validateSkill(raw(fm)).issues.filter(i => i.code === 'module_order').map(i => i.message)
    expect(msgs(`${ALL_VOICE_WA}\nmodules: [identity, greeting]`).join(' ')).toContain('"greeting" must come first')
    expect(msgs('channels: [whatsapp]\nmodules: [wrap_up, details]').join(' ')).toContain('"wrap_up" must come last')
    expect(msgs(`${ALL_VOICE_WA}\nmodules: [objections, pitch]`).join(' ')).toContain('must come after "pitch"')
    expect(msgs(`${ALL_VOICE_WA}\nmodules: [publish, changes]`).join(' ')).toContain('must come after "changes"')
    expect(codes(validateSkill(raw(`${ALL_VOICE_WA}\nmodules: [consent, consent]`)))).toContain('duplicate_module')
  })

  it('the helper alone reports the same issues', () => {
    expect(moduleIssues(['details', 'consent'], ['whatsapp']).map(i => i.code)).toEqual(['consent_after_send'])
    expect(moduleIssues(['greeting', 'identity', 'consent'], ['voice', 'whatsapp'])).toEqual([])
    expect(moduleIssues(['claim'], ['voice']).map(i => i.code)).toEqual(['module_no_channel'])
  })

  it('a modular skill with no channel and no section still has no channel', () => {
    expect(codes(validateSkill(raw('modules: [consent]')))).toContain('no_channels')
  })
})

describe('skills without modules render exactly as today', () => {
  const entry = BUILTIN_SKILLS.find(b => b.slug === DEFAULT_SKILL_SLUG)!
  const DEFAULT = parseSkill(entry.content, { builtin: true }).skill!

  it('the default showcase-offer is untouched: no modules, no follow-up section, the script version kept', () => {
    expect(DEFAULT.meta.modules).toBeUndefined()
    expect(DEFAULT.sections.follow_up).toBeUndefined()
    expect(DEFAULT.meta.scriptVersion).toBe(SCRIPT_VERSION)
    expect(entry.content).not.toContain('modules')
    expect(entry.content).toContain('THE CALL (a short one')
    expect(entry.content).toContain('1. They have heard the opening, in one breath')
    expect(DEFAULT.meta.opening).toBe('offer')
  })

  it.each([
    { name: 'no consent', consentWhatsApp: false, previewStarted: false, published: false },
    { name: 'preview started', consentWhatsApp: true, previewStarted: true, published: false },
    { name: 'published', consentWhatsApp: true, previewStarted: true, published: true },
  ])('the default voice prompt is byte-identical to the pre-modules script, $name', st => {
    for (const language of ['en', 'hi'] as const) {
      const shared = { language, personaName: PERSONA_NAMES[language], business: 'Ravi Stores', owner: 'Ravi', category: 'Sweet shop', city: 'Madurai', continuing: false, known: {}, now: NOW, ...st }
      expect(renderSystemPrompt(DEFAULT, ctx({ ...shared, status: st.published ? 'published' : 'interested' }))).toBe(legacySystemPrompt(shared))
    }
  })

  it('the default whatsapp prompt carries its own section whole and none of the module scaffolding', () => {
    const p = renderSystemPrompt(DEFAULT, ctx({ channel: 'whatsapp' }))
    expect(p).toContain(DEFAULT.sections.whatsapp!)
    expect(p).not.toContain('THE STEPS')
    expect(p).not.toContain('HOW YOU WRITE')
    expect(renderSystemPrompt(DEFAULT, ctx())).not.toContain('THE STEPS')
  })

  it('every skill without modules has meta.modules unset and keeps its listed tools exactly', () => {
    for (const b of BUILTIN_SKILLS) {
      const s = parseSkill(b.content, { builtin: true }).skill!
      if (LEAD_AGENT_SKILLS.some(l => l.slug === b.slug) || /^modules:/m.test(b.content)) continue
      expect(s.meta.modules, b.slug).toBeUndefined()
    }
    const two = parseSkill(BUILTIN_SKILLS.find(b => b.slug === 'showcase-two-call')!.content, { builtin: true }).skill!
    expect(two.meta.tools.voice).toEqual(['getSiteStatus', 'recordConsent', 'startPreview', 'addDetails', 'setAccountEmail', 'requestChange', 'publishSite', 'scheduleCallback', 'markOutcome', 'endCall', 'optOut', 'switchLanguage'])
  })
})

describe('the lead agents built from modules', () => {
  const EXPECT: Record<string, { channels: string[]; followUp: boolean; modules: string[]; flow: string }> = {
    'showcase-offer-modular': { channels: ['voice', 'whatsapp'], followUp: false, flow: 'one_call', modules: ['greeting', 'identity', 'pitch', 'objections', 'callback', 'consent', 'preview', 'details', 'changes', 'publish', 'wrap_up'] },
    'lead-greeter': { channels: ['voice'], followUp: false, flow: 'one_call', modules: ['greeting', 'identity'] },
    'lead-consent': { channels: ['voice', 'whatsapp'], followUp: false, flow: 'one_call', modules: ['consent'] },
    'lead-discovery': { channels: ['voice', 'whatsapp'], followUp: false, flow: 'one_call', modules: ['discovery'] },
    'lead-pitch': { channels: ['voice', 'whatsapp'], followUp: false, flow: 'one_call', modules: ['pitch', 'callback'] },
    'lead-objections': { channels: ['voice', 'whatsapp'], followUp: false, flow: 'one_call', modules: ['objections'] },
    'lead-details': { channels: ['whatsapp'], followUp: false, flow: 'whatsapp_only', modules: ['details'] },
    'lead-preview-guide': { channels: ['voice', 'whatsapp'], followUp: false, flow: 'one_call', modules: ['preview'] },
    'lead-change-requests': { channels: ['whatsapp'], followUp: false, flow: 'whatsapp_only', modules: ['changes'] },
    'lead-publisher': { channels: ['voice', 'whatsapp'], followUp: false, flow: 'one_call', modules: ['publish'] },
    'lead-claim-nudger': { channels: ['whatsapp'], followUp: true, flow: 'whatsapp_only', modules: ['claim'] },
    'lead-wrap-up': { channels: ['voice'], followUp: false, flow: 'one_call', modules: ['wrap_up'] },
  }

  it('are exactly the planned set, all lead agents, in BUILTIN_SKILLS after the three Showcase skills', () => {
    expect(LEAD_AGENT_SKILLS.map(s => s.slug)).toEqual(Object.keys(EXPECT))
    expect(LEAD_AGENT_SKILLS.every(s => s.audience === 'lead')).toBe(true)
    expect(BUILTIN_SKILLS.slice(3, 3 + LEAD_AGENT_SKILLS.length).map(b => b.slug)).toEqual(Object.keys(EXPECT))
    expect(LEAD_AGENT_SKILLS.find(s => s.slug === 'showcase-offer-modular')!.title).toBe('Showcase offer (modular)')
  })

  it.each(LEAD_AGENT_SKILLS.map(s => [s.slug, s] as const))('%s validates with zero issues, lists its modules and renders every channel with no leftover {{', (slug, b) => {
    const v = validateSkill(b.content, { builtin: true })
    expect(v.issues).toEqual([])
    expect(v.ok).toBe(true)
    const e = EXPECT[slug]
    const s = v.skill!
    expect(s.meta).toMatchObject({ name: slug, title: b.title, description: b.description, audience: 'lead', flow: e.flow, modules: e.modules })
    expect(s.meta.channels).toEqual(e.channels)
    expect(s.sections.follow_up !== undefined).toBe(e.followUp)
    expect(b.content).not.toMatch(/`|\$\{/)
    expect(v.tools.every(t => t.known)).toBe(true)
    const used: AgentChannel[] = [...s.meta.channels, ...(e.followUp ? (['follow_up'] as const) : [])]
    for (const ch of used) {
      const out = renderSystemPrompt(s, ctx({ channel: ch, consentWhatsApp: true, windowOpen: true }))
      expect(out, `${slug} ${ch}`).not.toMatch(/\{\{/)
      expect(out, `${slug} ${ch}`).toContain('THE STEPS')
      expect(out).toContain('call optOut at once')
      if (ch === 'voice') expect(out).toContain('HOW YOU TALK')
      if (ch === 'whatsapp') expect(out).toContain('unless the tool you called returned ok')
      // every tool a module lists for the channel is allowed on it
      for (const m of e.modules) for (const t of moduleByName(m)!.tools[ch] ?? []) expect(s.meta.tools[ch], `${slug} ${ch} ${t}`).toContain(t)
    }
  })

  it('voice agents keep a way to end the call, WhatsApp-only agents have no voice, a price only from what they know about us', () => {
    for (const b of LEAD_AGENT_SKILLS) {
      const s = parseSkill(b.content, { builtin: true }).skill!
      if (s.meta.channels.includes('voice')) expect(s.meta.tools.voice.some(t => ['markOutcome', 'endCall', 'scheduleCallback'].includes(t)), b.slug).toBe(true)
      else expect(s.sections.voice).toBeUndefined()
      // A price comes only from what the agent knows about us (about-us.ts), never from a skill's own words.
      const p = renderSystemPrompt(s, ctx({ channel: s.meta.channels[0] }))
      const at = p.indexOf(`\n${ABOUT_US_HEADING} (`)
      expect(at, b.slug).toBeGreaterThan(-1)
      expect(p.replace(p.slice(at, p.indexOf('\n\n', at + 1)), '')).not.toMatch(/₹|Rs\.? ?\d|\$\d/)
    }
  })

  it('the modular playbook walks the same steps as the default flow, in the same order', () => {
    const s = parseSkill(LEAD_AGENT_SKILLS.find(l => l.slug === 'showcase-offer-modular')!.content, { builtin: true }).skill!
    const p = renderSystemPrompt(s, ctx())
    const order = ['GREETING', 'IDENTITY', 'PITCH', 'OBJECTIONS', 'CALLBACK', 'WHATSAPP CONSENT', 'PREVIEW', 'SITE DETAILS', 'CHANGES', 'GO LIVE', 'WRAP-UP']
    const at = order.map(t => p.indexOf(`${order.indexOf(t) + 1}. ${t}\n`))
    expect(at.every(i => i >= 0)).toBe(true)
    expect([...at].sort((a, b) => a - b)).toEqual(at)
    // the default's voice tools are all available, the call-ending tools too
    const def = parseSkill(BUILTIN_SKILLS.find(b => b.slug === DEFAULT_SKILL_SLUG)!.content, { builtin: true }).skill!
    for (const t of def.meta.tools.voice) expect(s.meta.tools.voice, t).toContain(t)
    expect(p).toContain('between 09:30 and 20:30')
    expect(s.meta.scriptVersion).toBeNull()
  })
})
