import { NODE_MANIFEST, type NodeCategory, type NodeSpec, type SubNodeKind } from '@controller/lib/outreach/workflows/node-manifest'
import type { NodeText } from './node-text'

// What the palette and the add-node search offer, as n8n's node creator does: groups, inside them apps (one row each, opening
// to that app's actions) and plain nodes. A service node with operations is one entry per operation. Pure; the components
// translate the group and app names.

export const PALETTE_GROUPS = ['triggers', 'ai', 'apps', 'data', 'flow', 'core', 'human'] as const
export type PaletteGroup = (typeof PALETTE_GROUPS)[number]

/** Older nodes an items (n8n) workflow lists by their n8n node instead: If, Set, Wait, Merge, the data nodes, HTTP... */
export const REPLACED_IN_ITEMS: ReadonlySet<string> = new Set([
  'trigger.manual', 'trigger.webhook', 'trigger.schedule', 'trigger.workflow', 'trigger.error',
  'flow.wait', 'logic.if', 'logic.switch', 'set', 'end', 'flow.noop', 'flow.subworkflow', 'flow.split', 'flow.stop', 'flow.loop', 'flow.parallel', 'flow.merge',
  'data.filter', 'data.sort', 'data.limit', 'data.remove_duplicates', 'data.split_out', 'data.aggregate', 'data.merge_lists', 'data.compare', 'data.lookup',
  'data.date', 'data.math', 'data.random', 'data.json', 'data.validate', 'run.meta', 'http.request', 'webhook.respond',
])

/** Whether the palette lists a node: items-only nodes need the items engine; an items workflow skips what an n8n node replaced. */
export const listedIn = (itemsMode: boolean | undefined) => (i: { type: string; spec: { items?: boolean } }): boolean =>
  itemsMode ? !REPLACED_IN_ITEMS.has(i.type) : !i.spec.items

/** The palette group of a manifest category: n8n's AI, App actions, Data transformation, Flow, Core, Human in the loop, Triggers. */
export const GROUP_OF: Record<NodeCategory, PaletteGroup> = {
  trigger: 'triggers',
  ai: 'ai',
  voice: 'ai',
  message: 'apps',
  store: 'apps',
  showcase: 'apps',
  contact: 'apps',
  google: 'apps',
  tool: 'apps',
  data: 'data',
  logic: 'flow',
  flow: 'flow',
  wait: 'flow',
  integration: 'core',
  people: 'human',
}

export interface PaletteItem {
  /** Unique across the palette: the node type, plus its operation. */
  id: string
  type: string
  /** What picking it presets on the node. */
  resource?: string
  operation?: string
  /** The name shown in the list: the operation's, else the node's. */
  label: string
  /** The resource's name, shown beside the label on a node with several resources. */
  hint?: string
  /** "WhatsApp: Send template", for a tooltip and the add-node search. */
  title: string
  description: string
  group: PaletteGroup
  category: NodeCategory
  /** The app this action is listed under; null for a plain node. */
  app: string | null
  spec: NodeSpec
  /** Can hang under an AI Agent as a tool as configured. */
  tool: boolean
  /** The manifest's English, kept searchable when the shown words are translated. */
  english: string[]
}

type Words = Pick<NodeText, 'label' | 'description' | 'optionLabel'>

/** True for a type that only hangs under a parent (a chat model, a legacy tool); an AI Agent that is also a step has exits and stays in the palette. */
const hangsOnly = (spec: NodeSpec) => !!spec.subNode && !(typeof spec.ports === 'function' || spec.ports.length > 0)

/** Every action the palette can add: one per operation of a service node, one per other node. Retired types are left out. */
export function paletteItems(words?: Words): PaletteItem[] {
  const out: PaletteItem[] = []
  for (const [type, spec] of Object.entries(NODE_MANIFEST)) {
    if (spec.deprecated) continue
    const label = words?.label(type) ?? spec.label
    const description = words?.description(type) ?? spec.description
    const group = GROUP_OF[spec.category] ?? 'core'
    const ops = spec.operations ?? []
    const manyResources = (spec.resources?.length ?? 0) > 1
    const app = spec.app ?? (ops.length > 1 ? label : null)
    if (!ops.length) {
      out.push({
        id: type, type, label, title: label, description, group, category: spec.category, app, spec,
        tool: spec.subNode === 'tool' || (!!spec.usableAsTool && !spec.trigger && !spec.subNode),
        english: [spec.label, spec.description],
      })
      continue
    }
    for (const op of ops) {
      const opLabel = words ? words.optionLabel(type, { key: 'operation' }, { value: op.value, label: op.label }) : op.label
      const resource = op.resource ? spec.resources?.find(r => r.value === op.resource) : undefined
      out.push({
        id: `${type}#${op.resource ?? ''}#${op.value}`, type, resource: op.resource, operation: op.value, label: opLabel,
        ...(manyResources && resource ? { hint: words ? words.optionLabel(type, { key: 'resource' }, resource) : resource.label } : {}),
        title: `${label}: ${opLabel}`, description: op.description ?? description, group, category: spec.category, app, spec,
        tool: !!spec.usableAsTool && !spec.trigger && !spec.subNode && !op.noTool,
        english: [spec.label, op.label, op.description ?? spec.description],
      })
    }
  }
  return out
}

/** The items the root palette and the add-node search list: sub-nodes only come from a parent's connector. */
export const mainItems = (items: readonly PaletteItem[]): PaletteItem[] => items.filter(i => !hangsOnly(i.spec))

/** What a parent's connector of `kind` takes: the sub-nodes of that kind, and for a tool every action that can be one. */
export const forSlot = (items: readonly PaletteItem[], kind: SubNodeKind): PaletteItem[] =>
  items.filter(i => (kind === 'tool' ? i.tool : i.spec.subNode === kind))

/** Items whose words hold every word typed; title matches first. */
export function searchItems(items: readonly PaletteItem[], query: string, skip: (item: PaletteItem) => boolean = () => false, limit = 60): PaletteItem[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const hay = (i: PaletteItem) => `${i.title} ${i.type} ${i.operation ?? ''} ${i.description} ${i.app ?? ''} ${i.group} ${i.english.join(' ')}`.toLowerCase()
  const head = words[0] ?? ''
  return items
    .filter(i => !skip(i) && words.every(w => hay(i).includes(w)))
    .sort((a, b) => Number(b.label.toLowerCase().startsWith(head)) - Number(a.label.toLowerCase().startsWith(head)))
    .slice(0, limit)
}

/** One row of a group: an app that opens to its actions, or a node that is added as it is. */
export type PaletteEntry = { kind: 'app'; name: string; items: PaletteItem[] } | { kind: 'node'; item: PaletteItem }

/** The group's rows: apps first (actions merged across the node types that share an app), then plain nodes, each in manifest order. */
export function groupEntries(items: readonly PaletteItem[], group: PaletteGroup): PaletteEntry[] {
  const inGroup = items.filter(i => i.group === group)
  const apps = new Map<string, PaletteItem[]>()
  const nodes: PaletteItem[] = []
  for (const i of inGroup) {
    if (i.app === null) nodes.push(i)
    else apps.set(i.app, [...(apps.get(i.app) ?? []), i])
  }
  // An app with one action is that action: no level to open.
  const entries: PaletteEntry[] = []
  for (const [name, list] of apps) entries.push(list.length === 1 ? { kind: 'node', item: list[0] } : { kind: 'app', name, items: list })
  return [...entries, ...nodes.map((item): PaletteEntry => ({ kind: 'node', item }))]
}

/** What a drag from the palette carries: JSON for an action or a block; a bare string is a node type. */
export interface PaletteDrop {
  type?: string
  resource?: string
  operation?: string
  block?: string
}

export const encodeDrop = (d: PaletteDrop): string => JSON.stringify(d)
export function decodeDrop(raw: string): PaletteDrop | null {
  if (!raw) return null
  if (!raw.startsWith('{')) return { type: raw }
  try {
    const v = JSON.parse(raw) as PaletteDrop
    return v && typeof v === 'object' && (typeof v.type === 'string' || typeof v.block === 'string') ? v : null
  } catch {
    return null
  }
}

export const dropOf = (i: Pick<PaletteItem, 'type' | 'resource' | 'operation'>): PaletteDrop => ({ type: i.type, ...(i.resource ? { resource: i.resource } : {}), ...(i.operation ? { operation: i.operation } : {}) })
/** The config a palette pick fixes on the new node. */
export const presetOf = (d: PaletteDrop): Record<string, unknown> => ({ ...(d.resource ? { resource: d.resource } : {}), ...(d.operation ? { operation: d.operation } : {}) })

const ITEMS_GROUP_ORDER = ['Triggers', 'Flow', 'Data transformation', 'Core', 'Files']

// The older flow and data nodes an items workflow still lists join the n8n group of the same name.
const JOINS: Partial<Record<PaletteGroup, string>> = { triggers: 'Triggers', flow: 'Flow', data: 'Data transformation' }
const itemsName = (i: Pick<PaletteItem, 'spec' | 'group'>): string | null => (i.spec.items && i.spec.group ? i.spec.group : JOINS[i.group] ?? null)

/** True for what an items workflow lists under the specs' own groups: the items nodes, every trigger, the older flow and data nodes. */
export const inItemsGroup = (i: Pick<PaletteItem, 'spec' | 'group'>): boolean => itemsName(i) !== null

/** In an items workflow the older integrations (Slack, Telegram...) are app actions, as in n8n; Core holds n8n's own core nodes. */
export const itemsRegroup = (i: PaletteItem): PaletteItem => (!i.spec.items && i.group === 'core' ? { ...i, group: 'apps' } : i)

/** An items workflow's node creator: the specs' own groups (Flow, Data transformation, Core, Files...), the legacy triggers joining "Triggers". */
export function itemsGroups(items: readonly PaletteItem[]): { name: string; items: PaletteItem[] }[] {
  const map = new Map<string, PaletteItem[]>()
  for (const i of items) {
    const name = itemsName(i)
    if (name) map.set(name, [...(map.get(name) ?? []), i])
  }
  const rank = (n: string) => (ITEMS_GROUP_ORDER.includes(n) ? ITEMS_GROUP_ORDER.indexOf(n) : ITEMS_GROUP_ORDER.length)
  return [...map.entries()].sort((a, b) => rank(a[0]) - rank(b[0]) || a[0].localeCompare(b[0])).map(([name, list]) => ({ name, items: list }))
}
