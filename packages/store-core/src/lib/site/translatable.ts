import { createHash } from 'node:crypto'
import type { Block, CodeNode, CodeValue, PageDoc } from '@jeffi/site-blocks'
import { isSectionBlock, siteRegistry } from './blocks'
import { isRichText } from './code/rich'

// The store's own words inside site content (page-builder documents, homepage section rows, hero slides, code
// sections, policies, store texts): each under a stable field key for content_translations, and put back. One walk
// both lists and replaces, so the keys always agree. Links, media, codes and structure are never touched. Pure.

export type TextKind = 'short' | 'long' | 'html'
/** Where a text sits, for the admin panel: a group (block or section type, policy), a part and an item number. */
export type TextLabel = { group: string | null; part: string; n: number | null }
export type TextField = { key: string; text: string; kind: TextKind; label: TextLabel }
/** Called once per text; returns the translation to put in its place, or undefined to keep it. */
export type TextVisit = (key: string, text: string, kind: TextKind, label: TextLabel) => string | undefined

// content_translations.field is varchar(60).
const MAX_KEY = 60
const LETTER = /\p{L}/u
const LINKISH = /^(https?:\/\/|\/|#|mailto:|tel:|www\.)/i
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
// A lone lowercase token is an option, slug, class or icon name, not copy.
const TOKEN = /^[a-z0-9]+(?:[_:.-][a-z0-9]+)*$/

export function isTranslatable(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const s = value.trim()
  return !!s && LETTER.test(s) && !LINKISH.test(s) && !EMAIL.test(s) && !TOKEN.test(s)
}

/** The stored field name for a path: the path itself when it fits, else a hash (html keeps its marker). */
export function fieldKey(path: string, kind: TextKind = 'short'): string {
  if (path.length <= MAX_KEY) return path
  const hash = createHash('sha256').update(path).digest('hex').slice(0, 24)
  return kind === 'html' ? `#~r${hash}` : `#${hash}`
}

export const isHtmlKey = (key: string) => key.startsWith('#~r') || key.includes('~r.')

const kindOf = (text: string): TextKind => (text.length > 120 || text.includes('\n') ? 'long' : 'short')
const itemNumber = (path: string): number | null => {
  const m = path.match(/\.(\d+)(?:\.[^.]*)?$/)
  return m ? Number(m[1]) + 1 : null
}

/** A translation in the source's place: the source's own leading and trailing whitespace kept. */
export function inPlace(source: string, translated: string): string {
  const lead = source.match(/^\s*/)?.[0] ?? ''
  const trail = source.match(/\s*$/)?.[0] ?? ''
  return `${lead}${translated.trim()}${trail}`
}

function emit(visit: TextVisit, path: string, text: string, kind: TextKind, label: TextLabel): string {
  const out = visit(fieldKey(path, kind), text.trim(), kind, label)
  return out === undefined || !out.trim() ? text : inPlace(text, out)
}

// ── Free-form JSON (section config, composed trees): strings under copy keys only ─────────────────

/** Keys whose string values are copy. Everything else (urls, images, icons, colours, slugs, ids, names) is kept. */
export const TEXT_KEYS = new Set([
  'title', 'subtitle', 'sub', 'heading', 'subheading', 'headline', 'eyebrow', 'kicker', 'label', 'text', 'body', 'desc',
  'description', 'caption', 'excerpt', 'quote', 'role', 'badge', 'badgeText', 'badge_text', 'cta', 'ctaLabel', 'cta_label',
  'buttonLabel', 'note', 'message', 'tagline', 'question', 'answer', 'q', 'a', 'alt', 'placeholder', 'callouts', 'prize',
  'summary', 'hint', 'subtext', 'highlight', 'offer', 'terms',
])

export function walkJson(value: unknown, path: string, key: string | null, group: string | null, visit: TextVisit): unknown {
  if (typeof value === 'string') {
    if (!key || !TEXT_KEYS.has(key) || !isTranslatable(value)) return value
    return emit(visit, path, value, kindOf(value), { group, part: key, n: itemNumber(path) })
  }
  if (Array.isArray(value)) {
    let changed = false
    const out = value.map((v, i) => {
      // An array of strings is copy when its key is (callouts: [...]).
      const next = walkJson(v, `${path}.${i}`, key, group, visit)
      if (next !== v) changed = true
      return next
    })
    return changed ? out : value
  }
  if (value && typeof value === 'object') {
    let out: Record<string, unknown> | null = null
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const next = walkJson(v, `${path}.${k}`, k, group, visit)
      if (next !== v) (out ??= { ...(value as Record<string, unknown>) })[k] = next
    }
    return out ?? value
  }
  return value
}

// ── Code sections: text nodes, rich paragraphs (as html) and literal text attributes ───────────────

const TEXT_ATTRS = new Set(['alt', 'title', 'placeholder', 'aria-label', 'ariaLabel', 'label', 'text', 'heading', 'subtitle', 'description', 'caption', 'cta', 'ctaLabel'])

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const unesc = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')

/** A rich paragraph's children as html: text and inline marks (links carry their href). */
export function richToHtml(children: CodeNode[]): string {
  return children
    .map(c => {
      if (c.t === 'text') return esc(c.value)
      if (c.t !== 'el') return ''
      if (c.tag === 'br') return '<br>'
      const href = c.tag === 'a' && c.props.href?.k === 'lit' ? ` href="${esc(String(c.props.href.v)).replace(/"/g, '&quot;')}"` : ''
      return `<${c.tag}${href}>${richToHtml(c.children)}</${c.tag}>`
    })
    .join('')
}

/**
 * Translated html back into a rich paragraph's children. Marks must match the source's; links keep the source's
 * props in order (a translation never changes where a link goes). Null when it does not parse back.
 */
export function htmlToRich(html: string, source: CodeNode[]): CodeNode[] | null {
  const links: CodeNode[] = []
  const collect = (nodes: CodeNode[]) => nodes.forEach(n => n.t === 'el' && (n.tag === 'a' && links.push(n), collect(n.children)))
  collect(source)
  const root: CodeNode[] = []
  const stack: { tag: string; children: CodeNode[]; props: Record<string, CodeValue> }[] = []
  const top = () => (stack.length ? stack[stack.length - 1].children : root)
  let link = 0
  for (const m of html.matchAll(/<(\/?)([a-z][a-z0-9]*)\b[^>]*>|[^<]+/gi)) {
    if (!m[2]) {
      top().push({ t: 'text', value: unesc(m[0]) })
      continue
    }
    const tag = m[2].toLowerCase()
    if (m[1]) {
      const open = stack.pop()
      if (!open || open.tag !== tag) return null
      top().push({ t: 'el', tag, props: open.props, children: open.children })
    } else if (tag === 'br') top().push({ t: 'el', tag, props: {}, children: [] })
    else if (['strong', 'em', 'b', 'i', 'u', 's', 'a'].includes(tag)) {
      const src = tag === 'a' ? links[link++] : null
      if (tag === 'a' && (!src || src.t !== 'el')) return null
      stack.push({ tag, children: [], props: src && src.t === 'el' ? src.props : {} })
    } else return null
  }
  return stack.length ? null : root
}

function walkCode(node: CodeNode, path: string, prefix: string, group: string, visit: TextVisit): CodeNode {
  const ref = node.id ?? path
  if (node.t === 'text') {
    if (!isTranslatable(node.value)) return node
    const next = emit(visit, `${prefix}~t.${ref}`, node.value, kindOf(node.value), { group, part: 'text', n: null })
    return next === node.value ? node : { ...node, value: next }
  }
  if (node.t === 'expr') {
    const v = node.value
    if (v.k !== 'lit' || !isTranslatable(v.v)) return node
    const next = emit(visit, `${prefix}~t.${ref}`, v.v, kindOf(v.v), { group, part: 'text', n: null })
    return next === v.v ? node : { ...node, value: { k: 'lit', v: next } }
  }
  if (node.t === 'el' && isRichText(node)) {
    const html = richToHtml(node.children)
    if (!LETTER.test(html.replace(/<[^>]*>/g, ''))) return node
    const out = visit(fieldKey(`${prefix}~r.${ref}`, 'html'), html, 'html', { group, part: 'text', n: null })
    const children = out && out !== html ? htmlToRich(out, node.children) : null
    return children ? { ...node, children } : node
  }
  if (node.t === 'el' || node.t === 'cmp') {
    let props: Record<string, CodeValue> | null = null
    for (const [attr, v] of Object.entries(node.props)) {
      if (!TEXT_ATTRS.has(attr) || v.k !== 'lit' || !isTranslatable(v.v)) continue
      const next = emit(visit, `${prefix}~a.${ref}.${attr}`, v.v, 'short', { group, part: attr, n: null })
      if (next !== v.v) (props ??= { ...node.props })[attr] = { k: 'lit', v: next }
    }
    const children = mapChildren(node.children, path, prefix, group, visit)
    let render = node.t === 'cmp' ? node.render : undefined
    if (render) {
      const body = walkCode(render.body, `${path}.r`, prefix, group, visit)
      if (body !== render.body) render = { ...render, body }
    }
    if (!props && children === node.children && render === (node.t === 'cmp' ? node.render : undefined)) return node
    return { ...node, props: props ?? node.props, children, ...(render ? { render } : {}) } as CodeNode
  }
  if (node.t === 'frag') {
    const children = mapChildren(node.children, path, prefix, group, visit)
    return children === node.children ? node : { ...node, children }
  }
  if (node.t === 'each') {
    const body = walkCode(node.body, `${path}.e`, prefix, group, visit)
    return body === node.body ? node : { ...node, body }
  }
  if (node.t === 'cond') {
    const then = walkCode(node.then, `${path}.y`, prefix, group, visit)
    const other = node.else ? walkCode(node.else, `${path}.n`, prefix, group, visit) : undefined
    return then === node.then && other === node.else ? node : { ...node, then, ...(other ? { else: other } : {}) }
  }
  return node
}

function mapChildren(children: CodeNode[], path: string, prefix: string, group: string, visit: TextVisit): CodeNode[] {
  let changed = false
  const out = children.map((c, i) => {
    const next = walkCode(c, `${path}.${i}`, prefix, group, visit)
    if (next !== c) changed = true
    return next
  })
  return changed ? out : children
}

// ── Blocks ─────────────────────────────────────────────────────────────────────────────────────────

const SECTION_COPY = { title: 'title', subtitle: 'subtitle', eyebrow: 'eyebrow', ctaLabel: 'ctaLabel' } as const
/** Copy columns of a hero slide (a hero block's `slides`, the hero_slides table). */
export const SLIDE_TEXT = ['title', 'subtitle', 'badge_text', 'cta_label'] as const

function walkBlock(b: Block, visit: TextVisit): Block {
  const prefix = `b.${b.id}`
  const group = b.type
  const props = b.props as Record<string, unknown>
  let next: Record<string, unknown> | null = null
  const set = (k: string, v: unknown) => {
    if (v !== props[k]) (next ??= { ...props })[k] = v
  }
  const text = (k: string, part = k) => {
    const v = props[k]
    if (isTranslatable(v)) set(k, emit(visit, `${prefix}.${k}`, v, kindOf(v), { group, part, n: null }))
  }

  if (b.type === 'code_section') {
    const compiled = props.compiled as { ast?: CodeNode } | null | undefined
    if (compiled?.ast && typeof compiled.ast === 'object') {
      const ast = walkCode(compiled.ast, '0', prefix, group, visit)
      if (ast !== compiled.ast) set('compiled', { ...compiled, ast })
    }
  } else if (isSectionBlock(b.type)) {
    for (const k of Object.keys(SECTION_COPY)) text(k)
    set('config', walkJson(props.config, `${prefix}.config`, null, group, visit))
    if (Array.isArray(props.slides)) {
      const slides = props.slides as unknown[]
      const mapped = slides.map((sl, i) => {
        if (!sl || typeof sl !== 'object') return sl
        let out: Record<string, unknown> | null = null
        for (const k of SLIDE_TEXT) {
          const v = (sl as Record<string, unknown>)[k]
          if (!isTranslatable(v)) continue
          const t = emit(visit, `${prefix}.slides.${i}.${k}`, v, kindOf(v), { group: 'slide', part: k, n: i + 1 })
          if (t !== v) (out ??= { ...(sl as Record<string, unknown>) })[k] = t
        }
        return out ?? sl
      })
      if (mapped.some((m, i) => m !== slides[i])) set('slides', mapped)
    }
  } else {
    const def = siteRegistry.get(b.type)
    for (const [k, meta] of Object.entries(def?.fields ?? {}) as [string, { kind: string; item?: { key: string; kind: string }[] }][]) {
      if (meta.kind === 'text' || meta.kind === 'richtext') {
        // A code or composed block's own name is only the owner's.
        if (k === 'label' && (b.type === 'composed' || b.type === 'code_section')) continue
        text(k)
      } else if (meta.kind === 'list' && Array.isArray(props[k])) {
        const keys = meta.item ? meta.item.filter(i => i.kind !== 'link').map(i => i.key) : ['label']
        const list = props[k] as unknown[]
        const mapped = list.map((item, i) => {
          if (!item || typeof item !== 'object') return item
          let out: Record<string, unknown> | null = null
          for (const ik of keys) {
            const v = (item as Record<string, unknown>)[ik]
            if (!isTranslatable(v)) continue
            const t = emit(visit, `${prefix}.${k}.${i}.${ik}`, v, kindOf(v), { group, part: ik, n: i + 1 })
            if (t !== v) (out ??= { ...(item as Record<string, unknown>) })[ik] = t
          }
          return out ?? item
        })
        if (mapped.some((m, i) => m !== list[i])) set(k, mapped)
      }
    }
    if (b.type === 'composed') set('tree', walkJson(props.tree, `${prefix}.tree`, null, group, visit))
  }
  return next ? { ...b, props: next } : b
}

/** Every block of a document (nested ones too), in order. */
function docBlocks(doc: PageDoc): Block[] {
  const seen = new Set<string>()
  const out: Block[] = []
  const add = (id: string) => {
    const b = doc.blocks[id]
    if (!b || seen.has(id)) return
    seen.add(id)
    out.push(b)
    for (const ids of Object.values(b.children ?? {})) ids.forEach(add)
  }
  doc.order.forEach(add)
  for (const id of Object.keys(doc.blocks)) add(id)
  return out
}

export function walkDoc(doc: PageDoc, visit: TextVisit): PageDoc {
  let blocks: Record<string, Block> | null = null
  for (const b of docBlocks(doc)) {
    const next = walkBlock(b, visit)
    if (next !== b) (blocks ??= { ...doc.blocks })[b.id] = next
  }
  return blocks ? { ...doc, blocks } : doc
}

// ── Rows: homepage sections, policies, a stored page's own title and SEO ──────────────────────────

const SECTION_COLUMNS = ['title', 'subtitle', 'eyebrow', 'cta_label'] as const

export function walkSectionRow<T extends { type?: string; config?: unknown }>(row: T, visit: TextVisit): T {
  const r = row as unknown as Record<string, unknown>
  const group = typeof row.type === 'string' ? row.type : null
  let out: Record<string, unknown> | null = null
  for (const k of SECTION_COLUMNS) {
    const v = r[k]
    if (!isTranslatable(v)) continue
    const t = emit(visit, k, v, kindOf(v), { group, part: k, n: null })
    if (t !== v) (out ??= { ...r })[k] = t
  }
  const config = walkJson(r.config, 'config', null, group, visit)
  if (config !== r.config) (out ??= { ...r }).config = config
  return (out ?? row) as T
}

export type PolicyLike = { slug: string; title: string; description: string; sections: { heading: string; body: string | string[] }[] }

export function walkPolicy<T extends PolicyLike>(policy: T, visit: TextVisit): T {
  const group = policy.slug
  const one = (path: string, v: string, part: string, n: number | null) => (isTranslatable(v) ? emit(visit, path, v, kindOf(v), { group, part, n }) : v)
  const title = one('title', policy.title, 'title', null)
  const description = one('description', policy.description, 'description', null)
  let changed = title !== policy.title || description !== policy.description
  const sections = policy.sections.map((s, i) => {
    const heading = one(`s.${i}.heading`, s.heading, 'heading', i + 1)
    const body = Array.isArray(s.body) ? s.body.map((line, j) => one(`s.${i}.body.${j}`, line, 'body', i + 1)) : one(`s.${i}.body`, s.body, 'body', i + 1)
    const same = heading === s.heading && (Array.isArray(body) ? body.every((l, j) => l === (s.body as string[])[j]) : body === s.body)
    if (same) return s
    changed = true
    return { ...s, heading, body }
  })
  return changed ? { ...policy, title, description, sections } : policy
}

/** A stored page's title and SEO text (site_pages.title / seo). */
export function walkPageMeta(meta: { title?: string | null; seo?: Record<string, unknown> | null }, visit: TextVisit) {
  const title = isTranslatable(meta.title) ? emit(visit, 'title', meta.title, 'short', { group: 'page', part: 'pageTitle', n: null }) : (meta.title ?? null)
  const seo = meta.seo && typeof meta.seo === 'object' ? { ...meta.seo } : {}
  for (const k of ['title', 'description']) {
    const v = seo[k]
    if (isTranslatable(v)) seo[k] = emit(visit, `seo.${k}`, v, kindOf(v), { group: 'page', part: k === 'title' ? 'seoTitle' : 'seoDescription', n: null })
  }
  return { title, seo }
}

/** Store texts shown to shoppers (Site Controls), by their field key. Stats are `[{ label, value }]`: labels only. */
export type StoreTexts = { metaTagline: string; metaDescription: string; aboutCopy: string; businessHours: string; statsJson: string }
export const STORE_TEXT_FIELDS = { metaTagline: 'meta_tagline', metaDescription: 'meta_description', aboutCopy: 'about_copy', businessHours: 'business_hours' } as const

function parseStats(raw: string): { label?: unknown }[] | null {
  if (!raw?.trim()) return null
  try {
    const v = JSON.parse(raw)
    return Array.isArray(v) ? v : null
  } catch {
    return null
  }
}

export function walkStoreTexts<T extends StoreTexts>(texts: T, visit: TextVisit): T {
  let out: T | null = null
  for (const [prop, key] of Object.entries(STORE_TEXT_FIELDS) as [keyof typeof STORE_TEXT_FIELDS, string][]) {
    const v = texts[prop]
    if (!isTranslatable(v)) continue
    const t = emit(visit, key, v, key === 'meta_tagline' ? 'short' : 'long', { group: 'store', part: key, n: null })
    if (t !== v) (out ??= { ...texts })[prop] = t as T[typeof prop]
  }
  const stats = parseStats(texts.statsJson)
  if (stats) {
    let changed = false
    const next = stats.map((s, i) => {
      if (!s || typeof s !== 'object' || !isTranslatable(s.label)) return s
      const label = emit(visit, `stats.${i}.label`, s.label, 'short', { group: 'store', part: 'statLabel', n: i + 1 })
      if (label === s.label) return s
      changed = true
      return { ...s, label }
    })
    if (changed) (out ??= { ...texts }).statsJson = JSON.stringify(next) as T['statsJson']
  }
  return out ?? texts
}

/** What a walk finds, without changing anything. */
export function collect(walk: (visit: TextVisit) => unknown): TextField[] {
  const out: TextField[] = []
  walk((key, text, kind, label) => {
    out.push({ key, text, kind, label })
    return undefined
  })
  return out
}

/** A visit that puts in the translations found for each key. */
export const replaceFrom = (found: ReadonlyMap<string, string>): TextVisit => key => found.get(key)
