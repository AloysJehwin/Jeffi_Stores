import type { AgentChannel } from '../../types'
import { CONSENT, DISCOVERY, GREETING, IDENTITY, OBJECTIONS, PITCH, QUALIFY } from './lead-core'
import { CALLBACK, CHANGES, CLAIM, DETAILS, PREVIEW, PUBLISH, WRAP_UP } from './lead-site'
import type { AgentModule } from './types'

export type { AgentModule } from './types'

/** The module library, in the order a Showcase conversation usually runs. */
export const MODULES: readonly AgentModule[] = [GREETING, IDENTITY, CONSENT, DISCOVERY, QUALIFY, PITCH, OBJECTIONS, DETAILS, PREVIEW, CHANGES, PUBLISH, CLAIM, CALLBACK, WRAP_UP]
export const MODULE_NAMES: readonly string[] = MODULES.map(m => m.name)

const BY_NAME = new Map(MODULES.map(m => [m.name, m]))
export const moduleByName = (name: string): AgentModule | undefined => BY_NAME.get(name)

/** The module names a front-matter value means: kebab-case and camelCase read as snake_case. */
export const moduleKey = (v: string): string => v.trim().replace(/([a-z0-9])([A-Z])/g, '$1_$2').replace(/-/g, '_').toLowerCase()

/** What a skill's tools gain from its modules, per channel, in module order (only the channels it uses). */
export function moduleTools(names: readonly string[], channels: readonly AgentChannel[]): Record<AgentChannel, string[]> {
  const out: Record<AgentChannel, string[]> = { voice: [], whatsapp: [], follow_up: [] }
  for (const n of names) {
    const m = moduleByName(n)
    if (!m) continue
    for (const ch of channels) for (const t of m.tools[ch] ?? []) if (!out[ch].includes(t)) out[ch].push(t)
  }
  return out
}

export interface ModuleIssue {
  level: 'error'
  code: string
  message: string
}

/** Duplicates, a channel a module has no text for, and the order rules (consent before a send, greeting first, wrap-up last). */
export function moduleIssues(names: readonly string[], channels: readonly AgentChannel[]): ModuleIssue[] {
  const issues: ModuleIssue[] = []
  const err = (code: string, message: string) => issues.push({ level: 'error', code, message })
  const known = names.filter(n => moduleByName(n))
  const seen = new Set<string>()
  for (const n of known) {
    if (seen.has(n)) err('duplicate_module', `Module "${n}" is listed twice`)
    seen.add(n)
  }
  for (const n of known) {
    const m = moduleByName(n)!
    for (const ch of channels) if (!m.text[ch]?.trim()) err('module_no_channel', `Module "${n}" has no instructions for ${ch}, which this skill uses; drop the module or the channel`)
  }
  known.forEach((n, i) => {
    const m = moduleByName(n)!
    if (m.position === 'first' && i !== 0) err('module_order', `Module "${n}" must come first`)
    if (m.position === 'last' && i !== known.length - 1) err('module_order', `Module "${n}" must come last`)
    for (const dep of m.after ?? []) {
      const at = known.indexOf(dep)
      if (at > i) {
        if (dep === 'consent') err('consent_after_send', `Module "${n}" sends or relies on WhatsApp, so "consent" must come before it`)
        else err('module_order', `Module "${n}" must come after "${dep}"`)
      }
    }
  })
  return issues
}

const indent = (t: string) => t.split('\n').map(l => `   ${l}`).join('\n')

// Rules a modular skill gets around its steps, so a skill that is only a list of modules is still complete.
const TALK_VOICE = [
  'HOW YOU TALK',
  '- One question at a time. One or two short sentences per turn.',
  '- Never invent facts about their business. Use only what they tell you and what tools return; never re-ask something they already answered.',
  '- Never say something worked (link sent, site started, change made, detail saved, site live, call booked) unless the tool you called returned ok and did not say otherwise.',
  '- Do not read out links, URLs or long numbers; links go by WhatsApp, and only with their consent.',
  '- Quote no prices beyond the free build and the free trial; promise no discounts. Asked for a price or anything else you do not know: call askTeam with their question, say our team will check and get back to them, and carry on with the call.',
].join('\n')

const TALK_WHATSAPP = [
  'HOW YOU WRITE',
  '- One or two sentences, warm and plain, no markdown, no links in your own words.',
  '- Ask for at most one thing at a time. Use only what they told you and what tools returned.',
  '- For prices, payments or complaints, say the team will get back to them here.',
].join('\n')

const ANY_POINT_VOICE = (tools: readonly string[]) =>
  [
    'AT ANY POINT',
    '- "Stop calling", "don\'t call me", "remove my number" or anything like it: call optOut at once and nothing else.',
    ...(tools.includes('scheduleCallback') ? ['- Busy or "call later": scheduleCallback with an ISO 8601 time in IST (+05:30) between 09:30 and 20:30. It is now {{now_ist}} IST.'] : []),
    '- If WhatsApp consent is not given, never promise a WhatsApp message; say our team will call back.',
  ].join('\n')

const ANY_POINT_FOLLOW_UP = 'Never contact someone who opted out, and never send twice for the same reason.'

/** The text a modular skill adds to a channel: the talking rules, the modules as numbered steps, then the closing rules. */
export function moduleBlocks(names: readonly string[], channel: AgentChannel, tools: readonly string[]): { before: string; steps: string; after: string } {
  const mods = names.map(moduleByName).filter((m): m is AgentModule => !!m && !!m.text[channel]?.trim())
  if (!mods.length) return { before: '', steps: '', after: '' }
  const steps =
    'THE STEPS, in this order. Finish one before the next; skip a step that does not apply or is already done (see where things stand below).\n' +
    mods.map((m, i) => `${i + 1}. ${m.title.toUpperCase()}\n${indent(m.text[channel]!)}`).join('\n')
  if (channel === 'voice') return { before: TALK_VOICE, steps, after: ANY_POINT_VOICE(tools) }
  if (channel === 'whatsapp') return { before: TALK_WHATSAPP, steps, after: '' }
  return { before: '', steps, after: ANY_POINT_FOLLOW_UP }
}
