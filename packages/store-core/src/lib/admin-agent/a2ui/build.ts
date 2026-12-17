// Builds A2UI surfaces from a nested tree (the wire format is a flat list of components by id).

import { A2UI_CATALOG_ID, A2UI_VERSION, type A2uiComponent, type A2uiMessage, type Hints, type SurfaceOrigin } from './protocol'

export interface Node {
  component: string
  hints?: Hints
  [prop: string]: unknown
}

interface Template {
  template: Node
  path: string
}

const isNode = (v: unknown): v is Node => !!v && typeof v === 'object' && typeof (v as Node).component === 'string'
const isTemplate = (v: unknown): v is Template => !!v && typeof v === 'object' && isNode((v as Template).template)
const clean = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null))

export function el(component: string, props: Record<string, unknown> = {}, hints?: Hints): Node {
  const h = hints ? (clean(hints as Record<string, unknown>) as Hints) : undefined
  return { component, ...clean(props), ...(h && Object.keys(h).length ? { hints: h } : {}) }
}

type Kids = Array<Node | null | undefined | false>
const kids = (c: Kids) => c.filter(Boolean) as Node[]

interface LayoutOpts {
  justify?: 'start' | 'center' | 'end' | 'spaceBetween' | 'spaceAround' | 'spaceEvenly' | 'stretch'
  align?: 'start' | 'center' | 'end' | 'stretch'
  weight?: number
}

export const text = (value: unknown, o: { caption?: boolean; weight?: number; hints?: Hints } = {}) =>
  el('Text', { text: value, variant: o.caption ? 'caption' : undefined, weight: o.weight }, o.hints)
export const icon = (name: string, hints?: Hints) => el('Icon', { name }, hints)
export const image = (url: string, o: { description?: string; variant?: string; fit?: string } = {}) =>
  el('Image', { url, description: o.description, variant: o.variant ?? 'smallFeature', fit: o.fit ?? 'cover' })
export const video = (url: string, posterUrl?: string) => el('Video', { url, posterUrl })
export const audio = (url: string, description?: string) => el('AudioPlayer', { url, description })
export const row = (children: Kids, o: LayoutOpts = {}) => el('Row', { children: kids(children), ...o })
export const col = (children: Kids, o: LayoutOpts = {}) => el('Column', { children: kids(children), ...o })
export const list = (children: Kids, hints?: Hints) => el('List', { children: kids(children) }, hints)
/** A List that scrolls sideways, its items a fixed width. */
export const hlist = (children: Kids, hints?: Hints) => el('List', { children: kids(children), direction: 'horizontal' }, hints)
export const card = (child: Node, hints?: Hints) => el('Card', { child }, hints)
export const divider = () => el('Divider')
export const tabs = (items: Array<{ title: string; child: Node }>) => el('Tabs', { tabs: items })
export const modal = (trigger: Node, content: Node) => el('Modal', { trigger, content })

export const bind = (path: string) => ({ '@path': path })
export const call = (name: string, args: Record<string, unknown>) => ({ '@call': name, args })
export const event = (name: string, context?: Record<string, unknown>) => ({ event: { name, ...(context ? { context } : {}) } })
export const openUrl = (url: string) => ({ functionCall: call('openUrl', { url }) })

export const requiredCheck = (path: string, message: string) => ({ condition: call('required', { value: bind(path) }), message })

/** A check that only applies once the field has a value, so an optional field may stay empty. */
export const filledCheck = (path: string, fn: string, args: Record<string, unknown>, message: string) => ({
  condition: call('or', {
    values: [call('not', { value: call('required', { value: bind(path) }) }), call(fn, { value: bind(path), ...clean(args) })],
  }),
  message,
})

/** Gives a component the label (and description) a screen reader announces. */
export const labelled = (node: Node, label: string, description?: string): Node =>
  label.trim() ? { ...node, '@accessibility': { label, ...(description ? { description } : {}) } } : node

export const button = (
  label: Node | string,
  action: Record<string, unknown>,
  o: { variant?: 'default' | 'primary' | 'borderless'; checks?: unknown[]; weight?: number; hints?: Hints; label?: string } = {}
) => {
  const node = el(
    'Button',
    {
      child: typeof label === 'string' ? text(label) : label,
      action,
      variant: o.variant,
      weight: o.weight,
      '@checks': o.checks?.length ? o.checks : undefined,
    },
    o.hints
  )
  return o.label ? labelled(node, o.label) : node
}

/** How many components a tree flattens to. */
export function countNodes(node: Node): number {
  let n = 1
  for (const v of Object.values(node)) {
    if (isNode(v)) n += countNodes(v)
    else if (Array.isArray(v)) n += v.reduce((sum: number, c: any) => sum + (isNode(c) ? countNodes(c) : isNode(c?.child) ? countNodes(c.child) : 0), 0)
  }
  return n
}

export function flatten(root: Node): A2uiComponent[] {
  const out: A2uiComponent[] = []
  let n = 0
  const ref = (node: Node) => {
    const id = `c${++n}`
    visit(node, id)
    return id
  }
  function visit(node: Node, id: string) {
    const comp: A2uiComponent = { id, component: node.component }
    out.push(comp)
    for (const [key, v] of Object.entries(node)) {
      if (key === 'component' || key === 'hints' || v === undefined) continue
      if ((key === 'child' || key === 'trigger' || key === 'content') && isNode(v)) comp[key] = ref(v)
      else if (key === 'children' && Array.isArray(v)) comp[key] = v.filter(isNode).map(ref)
      else if (key === 'children' && isTemplate(v)) comp[key] = { componentId: ref(v.template), path: v.path }
      else if (key === 'tabs' && Array.isArray(v)) comp[key] = v.map(t => ({ title: t.title, child: ref(t.child) }))
      else comp[key] = v
    }
    if (node.hints) comp['@metadata'] = { extensions: { jeffi: node.hints } }
  }
  visit(root, 'root')
  return out
}

/** The inverse of flatten, for embedding one surface's tree in another (static children only). */
export function unflatten(components: A2uiComponent[]): Node | null {
  const byId = new Map(components.map(c => [c.id, c]))
  const build = (id: unknown, seen: Set<string>): Node | null => {
    const c = typeof id === 'string' ? byId.get(id) : undefined
    if (!c || seen.has(c.id)) return null
    const path = new Set(seen).add(c.id)
    const node: Node = { component: c.component }
    for (const [key, v] of Object.entries(c)) {
      if (key === 'id' || key === 'component') continue
      if (key === '@metadata') node.hints = (v as any)?.extensions?.jeffi
      else if (key === 'child' || key === 'trigger' || key === 'content') node[key] = build(v, path) ?? text('')
      else if (key === 'children' && Array.isArray(v)) node[key] = v.map(i => build(i, path)).filter(Boolean)
      else if (key === 'tabs' && Array.isArray(v)) node[key] = v.map((t: any) => ({ title: t.title, child: build(t.child, path) ?? text('') }))
      else node[key] = v
    }
    return node
  }
  return build('root', new Set())
}

export const newSurfaceId = (kind: string) => `${kind}_${globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`

export function surface(o: {
  kind: string
  origin: SurfaceOrigin
  root?: Node
  components?: A2uiComponent[]
  data?: Record<string, unknown>
  id?: string
}): A2uiMessage[] {
  const surfaceId = o.id ?? newSurfaceId(o.kind)
  const messages: A2uiMessage[] = [
    {
      version: A2UI_VERSION,
      createSurface: { surfaceId, catalogId: A2UI_CATALOG_ID, metadata: { extensions: { jeffi: { origin: o.origin } } } },
    },
    { version: A2UI_VERSION, updateComponents: { surfaceId, components: o.components ?? flatten(o.root!) } },
  ]
  if (o.data && Object.keys(o.data).length) messages.push({ version: A2UI_VERSION, updateDataModel: { surfaceId, path: '/', value: o.data } })
  return messages
}
