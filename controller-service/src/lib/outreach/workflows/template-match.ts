import type { RequirementKind, TemplateRequirement } from './templates'

// The setup step's matching, pure so the browser and the tests share it. A requirement is matched to something this
// installation has by name or slug; the user may pick another, create the agent from its library entry, or leave it.

export interface PickOption {
  value: string
  label: string
}

export interface SetupSources {
  agents: { id: string; slug?: string; title?: string }[]
  lists: { id: string; name: string }[]
  workflows: { id: string; name: string }[]
  whatsappTemplates: { slug: string; name: string }[]
  smsTemplates: { slug: string; name: string }[]
  /** Secret names that are set (never values). */
  secrets: string[]
  /** Agent slugs that have a library entry to create from. */
  libraryAgents: string[]
}

export interface SetupItem {
  key: string
  kind: RequirementKind
  name: string
  options: PickOption[]
  /** The option the requirement matched by name, if any. */
  matched: string | null
  canCreate: boolean
}

/** What the user decided for one requirement. `use` is an agent, list or workflow id, or a template slug. */
export interface SetupChoice {
  use?: string
  create?: boolean
  leave?: boolean
}
export type SetupChoices = Record<string, SetupChoice>

export const KIND_LABEL: Record<RequirementKind, string> = {
  agent: 'Agent',
  list: 'List',
  whatsapp_template: 'WhatsApp template',
  sms_template: 'SMS template',
  workflow: 'Workflow',
  secret: 'Secret',
}

export const reqKey = (r: TemplateRequirement): string => `${r.kind}:${r.name}`

const same = (a: string | undefined, b: string) => !!a && a.trim().toLowerCase() === b.trim().toLowerCase()

export function matchRequirements(reqs: readonly TemplateRequirement[], src: SetupSources): SetupItem[] {
  return reqs.map(r => {
    let options: PickOption[] = []
    let matched: string | null = null
    if (r.kind === 'agent') {
      options = src.agents.map(a => ({ value: a.id, label: a.title ? `${a.title}${a.slug ? ` (${a.slug})` : ''}` : a.slug ?? a.id }))
      matched = src.agents.find(a => same(a.slug, r.name))?.id ?? null
    } else if (r.kind === 'list') {
      options = src.lists.map(l => ({ value: l.id, label: l.name }))
      matched = src.lists.find(l => same(l.name, r.name))?.id ?? null
    } else if (r.kind === 'workflow') {
      options = src.workflows.map(w => ({ value: w.id, label: w.name }))
      matched = src.workflows.find(w => same(w.name, r.name))?.id ?? null
    } else if (r.kind === 'whatsapp_template' || r.kind === 'sms_template') {
      const list = r.kind === 'whatsapp_template' ? src.whatsappTemplates : src.smsTemplates
      options = list.map(t => ({ value: t.slug, label: t.name || t.slug }))
      matched = list.find(t => same(t.slug, r.name) || same(t.name, r.name))?.slug ?? null
    } else matched = src.secrets.includes(r.name) ? r.name : null
    return { key: reqKey(r), kind: r.kind, name: r.name, options, matched, canCreate: r.kind === 'agent' && !matched && src.libraryAgents.includes(r.name) }
  })
}

/** Everything that matched by name is chosen to start with. */
export function defaultChoices(items: readonly SetupItem[]): SetupChoices {
  const out: SetupChoices = {}
  for (const i of items) if (i.matched && i.kind !== 'secret') out[i.key] = { use: i.matched }
  return out
}

/** Requirements with nothing decided: no match kept, no replacement picked, not created, not left. */
export function unresolvedItems(items: readonly SetupItem[], choices: SetupChoices): SetupItem[] {
  return items.filter(i => {
    const c = choices[i.key]
    if (c?.leave || c?.create) return false
    if (i.kind === 'secret') return !i.matched
    return !c?.use
  })
}
