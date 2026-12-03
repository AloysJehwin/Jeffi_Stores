// The tools' display blocks (also what old chats stored) turned into A2UI surfaces. Deterministic:
// every value shown comes from the block, and every link is re-checked here.

import { ENTITY_ROUTES, arr, fmtINR, fmtPct, fmtQty, humanizeKind, parseNumber } from '@/components/admin/agent/format'
import type { QuotationResolverBlock } from '@/components/admin/agent/QuotationResolver'
import {
  audio, bind, button, card, col, divider, el, event, icon, image, list, modal, openUrl, requiredCheck, row, surface, tabs, text, video,
  type Node,
} from './build'
import { isA2uiBlock, safeLinkUrl, safeMediaUrl, type A2uiBlock, type SurfaceOrigin, type Tone } from './protocol'

export type Data = Record<string, unknown>

// Caps that keep one surface within the component limit.
const ROWS_MAX = 100
const CELLS_MAX = 600
const LIST_MAX = 50
const MODAL_MAX = 70
const LINES_SHOWN = 8
const ITEMS_SHOWN = 6

const str = (v: unknown) => (v == null ? '' : String(v))
/** Data as literal text: Text reads simple Markdown. */
export const esc = (v: unknown) => str(v).replace(/([\\*_`~#[\]])/g, '\\$1')
export const bold = (v: unknown) => (str(v).trim() ? `**${esc(str(v).trim())}**` : '')
const code = (v: unknown) => `\`${str(v).replace(/`/g, "'")}\``
const plain = (v: unknown, caption = false) => text(esc(v), { caption })
const caption = (v: unknown) => text(esc(v), { caption: true })
const obj = (v: unknown): Record<string, any> => (v && typeof v === 'object' ? (v as Record<string, any>) : {})

const TONES: Tone[] = ['neutral', 'info', 'success', 'warn', 'danger']
export function toneOf(v: unknown): Tone | undefined {
  if (v === 'error') return 'danger'
  return TONES.includes(v as Tone) && v !== 'neutral' ? (v as Tone) : undefined
}
const badge = (label: unknown, tone?: unknown) => text(esc(label), { caption: true, hints: { badge: true, tone: toneOf(tone) } })

const TONE_ICON: Record<Tone, string> = { neutral: 'info', info: 'info', success: 'check', warn: 'warning', danger: 'error' }

const entityPath = (kind: string, id: unknown) => (ENTITY_ROUTES[kind] && str(id).trim() ? ENTITY_ROUTES[kind](encodeURIComponent(str(id).trim())) : null)

export function linkOf(href: unknown, entity?: unknown): string | null {
  const e = obj(entity)
  return (typeof e.kind === 'string' && entityPath(e.kind, e.id)) || safeLinkUrl(href)
}

/** The label, as a link when there is somewhere to go. */
const linked = (label: Node, url: string | null) => (url ? button(label, openUrl(url), { variant: 'borderless' }) : label)

const weighted = (node: Node, weight: number): Node => ({ ...node, weight })

const thumb = (src: unknown, fallback: string, variant = 'smallFeature') => {
  const url = safeMediaUrl(src)
  return url ? image(url, { variant }) : icon(fallback)
}

const more = (left: number) => (left > 0 ? caption(`${left} more not shown`) : null)

/** A list cut off at LIST_MAX entries. */
function capped<T>(entries: T[], make: (entry: T) => Node, hints?: { layout: 'grid' }): Node {
  const out = list(entries.slice(0, LIST_MAX).map(make), hints)
  return entries.length > LIST_MAX ? col([out, more(entries.length - LIST_MAX)]) : out
}

/** The first rows, then a Modal holding all of them. */
function collapsed(nodes: Node[], shown: number, noun: string): Node {
  if (nodes.length <= shown) return list(nodes)
  // A Modal opens on its trigger's click; the Button still needs an action, which the chat ignores.
  const trigger = button(`Show all ${nodes.length} ${noun}`, event('open_modal'), { variant: 'borderless' })
  return col([list(nodes.slice(0, shown - 2)), modal(trigger, col([list(nodes.slice(0, MODAL_MAX)), more(nodes.length - MODAL_MAX)]))])
}

const sections = (parts: Array<Node | null | false | undefined>) =>
  col((parts.filter(Boolean) as Node[]).flatMap((p, i) => (i ? [divider(), p] : [p])))

function formatValue(value: unknown, format?: unknown): string {
  if (value == null || value === '') return '—'
  const n = parseNumber(value)
  switch (format) {
    case 'inr':
      return fmtINR(value)
    case 'number':
      return n == null ? str(value) : fmtQty(n)
    case 'percent':
      return n == null ? str(value) : fmtPct(n)
    case 'date':
    case 'datetime': {
      const d = new Date(str(value))
      if (isNaN(d.getTime())) return str(value)
      const timeZone = 'Asia/Kolkata'
      return format === 'date'
        ? d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone })
        : d.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone })
    }
    default:
      return str(value)
  }
}

// ── Lists and tables ─────────────────────────────────────────────────────────

const pairRow = (key: unknown, value: Node) => row([weighted(caption(key), 1), weighted(value, 2)], { align: 'start' })

function tableNode(b: Record<string, any>): Node {
  const headers = arr<unknown>(b.headers)
  const rows = arr<unknown[]>(b.rows).filter(Array.isArray)
  const width = Math.min(12, Math.max(headers.length, ...rows.slice(0, ROWS_MAX).map(r => r.length), 1))
  const max = Math.min(ROWS_MAX, Math.floor(CELLS_MAX / (width + 1)))
  const cells = (values: unknown[], make: (v: unknown) => Node) =>
    row(Array.from({ length: width }, (_, i) => weighted(make(values[i] ?? ''), 1)), { align: 'start' })
  return col([
    list(
      [
        headers.length ? cells(headers, v => text(bold(v), { caption: true })) : null,
        headers.length ? divider() : null,
        ...rows.slice(0, max).map(r => cells(r, v => plain(v))),
      ],
      { layout: 'table' }
    ),
    rows.length > max ? caption(`${rows.length - max} more rows not shown`) : null,
  ])
}

function stockText(p: Record<string, any>): Node {
  const qty = parseNumber(p.stock_status ? p.inventory_qty : (p.stock ?? p.inventory_qty))
  if (p.stock_status) {
    const tone = p.stock_status === 'Out of Stock' ? 'danger' : p.stock_status === 'Low Stock' ? 'warn' : undefined
    return text(esc(qty == null ? p.stock_status : `${p.stock_status} · ${qty} on hand`), { caption: true, hints: { tone } })
  }
  if (qty == null) return caption('Stock —')
  const label = qty <= 0 ? 'Out of stock' : qty < 5 ? `Low stock (${qty})` : `${qty} in stock`
  return text(label, { caption: true, hints: { tone: qty <= 0 ? 'danger' : qty < 5 ? 'warn' : undefined } })
}

function productsNode(b: Record<string, any>): Node {
  return capped(
    arr<any>(b.products),
    p => {
      const price = parseNumber(p?.price)
      return card(
        row(
          [
            thumb(p?.image_url, 'shoppingCart'),
            weighted(
              col([
                linked(text(bold(p?.name)), entityPath('product', p?.id)),
                p?.sku ? text(code(p.sku), { caption: true }) : null,
                row([text(price == null || price <= 0 ? 'Price on request' : fmtINR(price)), stockText(obj(p))], { justify: 'spaceBetween' }),
                p?.subtitle ? caption(p.subtitle) : null,
              ]),
              1
            ),
          ],
          { align: 'start' }
        )
      )
    },
    { layout: 'grid' }
  )
}

function recordRow(o: { icon: string; title: unknown; url: string | null; detail: string[]; value?: string }): Node {
  return card(
    row(
      [
        icon(o.icon),
        weighted(col([linked(text(bold(o.title)), o.url), o.detail.length ? caption(o.detail.join(' · ')) : null]), 1),
        o.value ? text(bold(o.value)) : null,
      ],
      { align: 'center' }
    )
  )
}

const ordersNode = (b: Record<string, any>) =>
  capped(arr<any>(b.orders), o =>
    recordRow({
      icon: 'shoppingCart',
      title: [o?.order_number, o?.customer_name].filter(Boolean).join(' · '),
      url: entityPath('order', o?.id),
      detail: [str(o?.status), o?.created_at ? formatValue(o.created_at, 'date') : ''].filter(Boolean),
      value: o?.total !== undefined ? fmtINR(o.total) : undefined,
    })
  )

const customersNode = (b: Record<string, any>) =>
  capped(arr<any>(b.customers), c =>
    recordRow({
      icon: 'person',
      title: c?.name || c?.email,
      url: entityPath('customer', c?.id),
      detail: [str(c?.email), str(c?.phone), c?.total_orders !== undefined ? `${c.total_orders} orders` : ''].filter(Boolean),
      value: c?.lifetime_value !== undefined ? fmtINR(c.lifetime_value) : undefined,
    })
  )

// ── Records ──────────────────────────────────────────────────────────────────

const RECORD_ICON: Record<string, string> = {
  product: 'shoppingCart', order: 'shoppingCart', customer: 'person', customers: 'accountCircle', invoice: 'payment',
  quotation: 'folder', document: 'folder', coupon: 'star', campaign: 'send', email: 'mail', supplier: 'locationOn',
  shipment: 'locationOn', payment: 'payment', wallet: 'payment', report: 'info', metric: 'info', category: 'folder',
  brand: 'star', store: 'home', inventory: 'folder', alert: 'warning', rfq: 'mail',
}

function itemRow(it: Record<string, any>): Node {
  const img = safeMediaUrl(it.image_url)
  return row(
    [
      img ? image(img, { variant: 'icon' }) : null,
      weighted(col([linked(plain(it.title), linkOf(it.href, it.entity)), it.subtitle ? caption(it.subtitle) : null]), 1),
      it.badge?.label ? badge(it.badge.label, it.badge.tone) : null,
      it.value != null && it.value !== '' ? text(bold(formatValue(it.value, it.format))) : null,
    ],
    { align: 'center' }
  )
}

function recordNode(c: Record<string, any>): Node {
  const stats = arr<any>(c.stats).filter(s => s?.label)
  const fields = arr<any>(c.fields).filter(f => f?.label)
  const items = arr<any>(c.items).filter(i => i?.title)
  const badges = arr<any>(c.badges).filter(b => b?.label)
  const actions = arr<any>(c.actions)
    .filter(a => a?.label)
    .map(a => {
      const variant = a.primary ? ('primary' as const) : ('default' as const)
      if (a.prompt) return button(str(a.label), event('send_message', { text: str(a.prompt) }), { variant })
      const url = linkOf(a.href, a.entity)
      return url ? button(str(a.label), openUrl(url), { variant }) : null
    })
  const max = parseNumber(c.progress?.max)
  const done = parseNumber(c.progress?.value) ?? 0
  const kind = str(c.icon || c.entity?.kind)

  const header = row(
    [
      thumb(c.image_url, RECORD_ICON[kind] ?? (stats.length ? 'info' : 'folder'), 'avatar'),
      weighted(
        col([
          c.eyebrow ? caption(c.eyebrow) : null,
          linked(text(bold(c.title)), linkOf(c.href, c.entity)),
          c.subtitle ? caption(c.subtitle) : null,
        ]),
        1
      ),
      ...badges.map(b => badge(b.label, b.tone)),
    ],
    { align: 'start' }
  )

  return card(
    sections([
      header,
      stats.length
        ? row(
            stats.map(s => {
              const delta = typeof s.delta === 'number' ? `${s.delta >= 0 ? '▲' : '▼'} ${fmtPct(Math.abs(s.delta))}` : ''
              const hint = [delta, str(s.hint)].filter(Boolean).join(' ')
              return weighted(
                col([
                  caption(s.label),
                  text(bold(formatValue(s.value, s.format))),
                  hint ? text(esc(hint), { caption: true, hints: { tone: typeof s.delta === 'number' ? (s.delta >= 0 ? 'success' : 'danger') : undefined } }) : null,
                ]),
                1
              )
            }),
            { align: 'start' }
          )
        : null,
      fields.length ? list(fields.map(f => pairRow(f.label, linked(plain(formatValue(f.value, f.format)), linkOf(f.href, f.entity))))) : null,
      items.length ? collapsed(items.map(itemRow), ITEMS_SHOWN, 'items') : null,
      max && max > 0
        ? text(esc(`${c.progress.label ? `${c.progress.label}: ` : ''}${fmtQty(done)} / ${fmtQty(max)}`), {
            caption: true,
            hints: { progress: Math.min(1, Math.max(0, done / max)) },
          })
        : null,
      c.note ? text(esc(c.note), { hints: { tone: toneOf(c.tone) } }) : null,
      actions.some(Boolean) ? row(actions) : null,
    ]),
    { tone: toneOf(c.tone) }
  )
}

// ── Documents and change summaries ───────────────────────────────────────────

function lineDetail(l: Record<string, any>): string {
  let s = `${fmtQty(l.qty)}${l.unit ? ` ${l.unit}` : ''}`
  const base = str(l.baseQty).trim()
  if (base) s += /^[=≈(]/.test(base) ? ` ${base}` : ` · ${base}`
  const rate = parseNumber(l.rate)
  if (rate != null) {
    const note = str(l.rateNote).trim()
    s += ` × ${fmtINR(rate)}${!note ? '' : /^per\s+/i.test(note) ? `/${note.replace(/^per\s+/i, '')}` : ` ${note}`}`
  }
  const disc = parseNumber(l.discountPct)
  const tax = parseNumber(l.taxPct)
  if (disc != null && disc > 0) s += ` · ${fmtPct(disc)} off`
  if (tax != null) s += ` · GST ${fmtPct(tax)}`
  return s
}

function documentLine(l: Record<string, any>, i: number): Node {
  const sku = [l.variant ? esc(l.variant) : '', l.sku ? code(l.sku) : ''].filter(Boolean).join(' · ')
  return row(
    [
      weighted(
        col([
          linked(text(`${i + 1}. ${bold(l.name)}`), linkOf(l.href)),
          sku ? text(sku, { caption: true }) : null,
          caption(lineDetail(l)),
          l.warning ? row([icon('warning', { tone: 'warn' }), weighted(text(esc(l.warning), { caption: true, hints: { tone: 'warn' } }), 1)]) : null,
        ]),
        1
      ),
      text(bold(fmtINR(l.amount))),
    ],
    { align: 'start' }
  )
}

function documentNode(d: Record<string, any>): Node {
  const kind = humanizeKind(str(d.kind))
  const parties = arr<any>(d.parties)
  const meta = arr<any>(d.meta)
  const lines = arr<any>(d.lines)
  const totals = arr<any>(d.totals)
  return card(
    sections([
      row(
        [
          icon('folder'),
          weighted(
            col([
              kind && kind.toLowerCase() !== str(d.title).toLowerCase() ? caption(kind) : null,
              text(bold(d.title)),
              d.subtitle ? caption(d.subtitle) : null,
            ]),
            1
          ),
          d.status?.label ? badge(d.status.label, d.status.tone) : null,
        ],
        { align: 'start' }
      ),
      parties.length
        ? row(
            parties.map(p => weighted(col([caption(p?.label), text(bold(p?.name)), ...arr<unknown>(p?.lines).map(l => caption(l))]), 1)),
            { align: 'start' }
          )
        : null,
      meta.length ? list(meta.map(m => pairRow(m?.key, plain(m?.value)))) : null,
      lines.length ? collapsed(lines.map((l, i) => documentLine(obj(l), i)), LINES_SHOWN, 'items') : null,
      totals.length
        ? col(
            totals.map(t =>
              row([t?.emphasis ? text(bold(t.key)) : caption(t?.key), text(t?.emphasis ? bold(fmtINR(t.value)) : esc(fmtINR(t?.value)))], {
                justify: 'spaceBetween',
              })
            )
          )
        : null,
      d.notes ? col([caption('Notes'), plain(d.notes)]) : null,
      d.footnote ? caption(d.footnote) : null,
    ])
  )
}

function changeNode(c: Record<string, any>): Node {
  const changes = arr<any>(c.changes)
  const effects = arr<unknown>(c.effects)
  const warnings = arr<unknown>(c.warnings)
  const s = obj(c.subject)
  return card(
    sections([
      row(
        [
          icon('edit'),
          weighted(
            col([
              text(bold(c.title)),
              s.label ? linked(plain(s.label), linkOf(s.href)) : null,
              s.meta ? caption(s.meta) : null,
            ]),
            1
          ),
          c.requires ? row([icon('lock'), caption(c.requires)], { align: 'center' }) : null,
        ],
        { align: 'start' }
      ),
      changes.length
        ? list(
            changes.map(ch =>
              pairRow(
                ch?.field,
                col([
                  ch?.from != null && ch.from !== '' ? text(`~~${esc(ch.from)}~~`, { caption: true }) : null,
                  text(bold(ch?.to), { hints: { tone: toneOf(ch?.tone) } }),
                ])
              )
            )
          )
        : null,
      effects.length
        ? col([caption('On approval'), ...effects.map(e => row([icon('check', { tone: 'success' }), weighted(plain(e), 1)]))])
        : null,
      warnings.length
        ? card(col(warnings.map(w => row([icon('warning', { tone: 'warn' }), weighted(plain(w), 1)]))), { tone: 'warn' })
        : null,
    ])
  )
}

// ── Pickers, forms, tabs, media ──────────────────────────────────────────────

export function pickerNode(p: Record<string, any>, data: Data, path = '/pick'): Node {
  const options = arr<any>(p.options).filter(o => o?.id != null)
  const kind = str(p.choice_kind) || 'option'
  const ids = options.map(o => str(o.id))
  const labels = options.map(o => str(o.label || o.id))
  data[path.slice(1)] = []
  return col([
    text(`**Pick a ${esc(kind)}**${p.note ? ` — ${esc(p.note)}` : ''}`),
    el('ChoicePicker', {
      variant: 'mutuallyExclusive',
      options: options.map((o, i) => ({ label: o.sublabel ? `${labels[i]} — ${o.sublabel}` : labels[i], value: ids[i] })),
      value: bind(path),
      filterable: options.length > 8 ? true : undefined,
    }),
    button('Continue', event('pick_option', { kind, selected: bind(path), ids, labels }), {
      variant: 'primary',
      checks: [requiredCheck(path, 'Pick one first')],
    }),
  ])
}

export const FORM_INPUTS = ['text', 'long_text', 'number', 'checkbox', 'choice', 'multi_choice', 'date', 'time', 'datetime', 'slider']

/** Questions the agent needs answered before it can propose a change; submitting sends them back as a message. */
function formNode(b: Record<string, any>, data: Data, key: string): Node {
  const fields = arr<any>(b.fields).filter(f => f?.label).slice(0, 20)
  const values: Data = {}
  data[key] = values
  const checks: unknown[] = []
  const labels: string[] = []
  const context: Record<string, unknown> = {}

  const inputs = fields.map((f, i) => {
    const path = `/${key}/f${i}`
    const label = str(f.label)
    const type = FORM_INPUTS.includes(f.input) ? f.input : 'text'
    const options = arr<any>(f.options).map(o =>
      typeof o === 'object' && o ? { label: str(o.label ?? o.value), value: str(o.value ?? o.label) } : { label: str(o), value: str(o) }
    )
    const value = bind(path)
    const rules = f.required && type !== 'checkbox' && type !== 'slider' ? [requiredCheck(path, `${label} is required`)] : []
    checks.push(...rules)
    labels.push(label)
    context[`f${i}`] = value
    const common = { label, value, '@checks': rules.length ? rules : undefined }

    if (type === 'checkbox') {
      values[`f${i}`] = f.value === true || f.value === 'true'
      return el('CheckBox', common)
    }
    if ((type === 'choice' || type === 'multi_choice') && options.length) {
      values[`f${i}`] = (Array.isArray(f.value) ? f.value : f.value != null && f.value !== '' ? [f.value] : []).map(str)
      return el('ChoicePicker', {
        ...common,
        variant: type === 'choice' ? 'mutuallyExclusive' : 'multipleSelection',
        options,
        displayStyle: options.length <= 5 ? 'chips' : undefined,
        filterable: options.length > 8 ? true : undefined,
      })
    }
    if (type === 'slider') {
      const min = parseNumber(f.min) ?? 0
      const max = parseNumber(f.max) ?? 100
      values[`f${i}`] = parseNumber(f.value) ?? min
      return el('Slider', { ...common, min, max })
    }
    values[`f${i}`] = str(f.value)
    if (type === 'date' || type === 'time' || type === 'datetime') {
      return el('DateTimeInput', { ...common, enableDate: type !== 'time', enableTime: type !== 'date' })
    }
    return el('TextField', {
      ...common,
      placeholder: f.placeholder ? str(f.placeholder) : undefined,
      variant: type === 'long_text' ? 'longText' : type === 'number' ? 'number' : 'shortText',
    })
  })

  const intent = str(b.intent || b.title || 'Details')
  return card(
    col([
      b.title ? text(bold(b.title)) : null,
      b.note ? caption(b.note) : null,
      ...inputs,
      button(str(b.submit_label || 'Continue'), event('submit_form', { intent, labels, ...context }), { variant: 'primary', checks }),
    ])
  )
}

function mediaNode(b: Record<string, any>): Node | null {
  const url = safeMediaUrl(b.url)
  if (!url) return null
  const title = b.title ? str(b.title) : undefined
  if (b.kind === 'audio') return audio(url, title)
  return col([title ? plain(title) : null, video(url, safeMediaUrl(b.poster_url) ?? undefined)])
}

// ── Dispatch ─────────────────────────────────────────────────────────────────

/** One block as a tree; `key` namespaces any data it binds. Null when there is nothing safe to show. */
export function blockToNode(block: unknown, data: Data = {}, key = 'b0', depth = 0): Node | null {
  const b = obj(block)
  switch (b.type) {
    case 'text':
      return b.weight === 'muted' ? caption(b.value) : text(b.weight === 'bold' ? bold(b.value) : esc(b.value))
    case 'heading':
      return text(`${'#'.repeat(b.level === 1 ? 1 : b.level === 3 ? 3 : 2)} ${esc(b.value)}`)
    case 'kv_pairs':
      return list(arr<any>(b.pairs).map(p => pairRow(p?.key, plain(p?.value))))
    case 'table':
      return tableNode(b)
    case 'product_grid':
      return productsNode(b)
    case 'order_list':
      return ordersNode(b)
    case 'customer_list':
      return customersNode(b)
    case 'callout': {
      const tone = toneOf(b.tone) ?? 'info'
      return card(
        row([icon(TONE_ICON[tone], { tone }), weighted(col([b.title ? text(bold(b.title)) : null, plain(b.message)]), 1)], { align: 'start' }),
        { tone }
      )
    }
    case 'code_block':
      return text('```\n' + str(b.content).replace(/```/g, "'''") + '\n```')
    case 'link_button': {
      const url = safeLinkUrl(b.href)
      return url ? button(str(b.label || 'Open'), openUrl(url), { variant: 'primary' }) : null
    }
    case 'image_card':
      return card(
        row(
          [
            thumb(b.image_url, 'photo'),
            weighted(col([b.title ? linked(text(bold(b.title)), linkOf(b.href)) : null, b.subtitle ? caption(b.subtitle) : null]), 1),
          ],
          { align: 'center' }
        )
      )
    case 'choice_picker':
      return pickerNode(b, data, `/${key}`)
    case 'card':
      return b.title ? recordNode(b) : null
    case 'cards': {
      const cards = arr<any>(b.cards).filter(c => c?.title).slice(0, 24)
      return list(cards.map(recordNode), b.layout === 'list' ? undefined : { layout: 'grid' })
    }
    case 'document':
      return documentNode(b)
    case 'change_summary':
      return changeNode(b)
    case 'form':
      return depth === 0 && arr(b.fields).length ? formNode(b, data, key) : null
    case 'media':
      return mediaNode(b)
    case 'tabs': {
      if (depth > 0) return null
      const items = arr<any>(b.tabs)
        .map((t, i) => {
          const nodes = arr<unknown>(t?.blocks)
            .map((child, j) => blockToNode(child, data, `${key}_${i}_${j}`, depth + 1))
            .filter(Boolean) as Node[]
          return nodes.length ? { title: str(t.title || `Tab ${i + 1}`), child: col(nodes) } : null
        })
        .filter(Boolean) as Array<{ title: string; child: Node }>
      return items.length ? tabs(items) : null
    }
    default:
      return caption(`Unsupported block: ${str(b.type) || 'unknown'}`)
  }
}

export type DisplayBlock = A2uiBlock | QuotationResolverBlock

/**
 * Turns blocks into what the chat draws: runs of blocks become one A2UI surface each, the quotation
 * resolver stays a block (see docs/adr/0003-admin-agent.md), surfaces already built pass through.
 * `id` names the surfaces, so converting the same stored blocks again gives the same messages.
 */
export function toDisplayBlocks(blocks: unknown[], origin: SurfaceOrigin, id?: string): DisplayBlock[] {
  const out: DisplayBlock[] = []
  let nodes: Node[] = []
  let data: Data = {}
  const flush = () => {
    if (nodes.length) {
      const messages = surface({ kind: 'blocks', id: id ? `${id}_${out.length}` : undefined, origin, root: col(nodes), data })
      out.push({ type: 'a2ui', surfaceId: messages[0].createSurface!.surfaceId, messages })
    }
    nodes = []
    data = {}
  }
  blocks.forEach((block, i) => {
    const type = obj(block).type
    if (type === 'quotation_resolver' || isA2uiBlock(block)) {
      flush()
      out.push(block as DisplayBlock)
      return
    }
    let node: Node | null = null
    try {
      node = blockToNode(block, data, `b${i}`)
    } catch {
      node = caption('This block could not be shown')
    }
    if (node) nodes.push(node)
  })
  flush()
  return out
}
