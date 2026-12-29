import type { AgentChannel } from '../../types'

/** One job in a conversation (infra/docs/plans/PLATFORM_AGENTS.md): what to say per channel, the tools it may use, the facts it reads, what it records and when it is done. */
export interface AgentModule {
  /** The name a skill lists in `modules:` (lowercase letters, digits, underscores). */
  name: string
  title: string
  summary: string
  /** Instructions per channel; a channel with no text is one the module cannot run on. Placeholders are the skill ones. */
  text: Partial<Record<AgentChannel, string>>
  /** Tools the module needs per channel; a skill's allowed tools are the union of its modules' and its own. */
  tools: Partial<Record<AgentChannel, string[]>>
  /** The facts it reads (where-things-stand lines, tool results). */
  reads: string[]
  /** What it writes back (tool, field or outcome). */
  records: string[]
  /** When the step is finished. */
  done: string
  /** Modules that must come before this one when both are listed (validation). */
  after?: string[]
  /** Must be the first or the last module of a playbook. */
  position?: 'first' | 'last'
}
