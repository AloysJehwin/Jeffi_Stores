import type { AgentAudience } from '../types'
import { parseSkill } from './parse'
import { BUILTIN_SKILLS } from './builtin'

export interface TemplateTrigger {
  event: string
  delayMinutes: number
}

export interface BuiltinTemplate {
  slug: string
  title: string
  description: string
  audience: AgentAudience
  content: string
  channels: string[]
  trigger: TemplateTrigger | null
  toolCount: number
}

/** The template list for the agents screen: channels, trigger and tool count read from the front matter by the skill parser. Controller agents only; shopper agents are parked in shopper-library.ts. */
export function builtinTemplates(): BuiltinTemplate[] {
  return BUILTIN_SKILLS.map(b => {
    const skill = parseSkill(b.content, { builtin: true }).skill
    const meta = skill?.meta
    const channels: string[] = [...(meta?.channels ?? [])]
    if (skill?.sections.follow_up !== undefined) channels.push('follow_up')
    const tools = new Set(Object.values(meta?.tools ?? {}).flat())
    const trigger = meta && meta.trigger.event !== 'manual' ? { event: meta.trigger.event, delayMinutes: meta.trigger.delayMinutes } : null
    return { ...b, channels, trigger, toolCount: tools.size }
  })
}
