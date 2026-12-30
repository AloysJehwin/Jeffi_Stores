// The tools' display blocks (also what old chats stored) turned into A2UI surfaces. Deterministic:
// every value shown comes from the block, and every link is re-checked here.

import { analyzeRegex } from '@a2ui/web_core'
import { ENTITY_ROUTES, arr, drawnAbroad, drawnClock, drawnDates, fmtMoney, fmtPct, fmtQty, humanizeKind, parseNumber } from '@/lib/admin-agent/format'
import type { QuotationResolverBlock } from './quotation-resolver-types'
import {
  audio, bind, button, call, card, col, countNodes, divider, el, event, filledCheck, hlist, icon, image, labelled, list, modal, openUrl,
  requiredCheck, row, surface, tabs, text, video,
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
const DETAILS_PAIRS = 8
const DETAILS_BUDGET = 240
const GALLERY_MAX = 24
const CHECKLIST_MAX = 30
const QUANTITIES_MAX = 40
const COMPARE_MAX = 4
const PRESETS_MAX = 6
const FILTERS_MAX = 4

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

const thumb = (src: unknown, fallback: string, variant = 'smallFeature', alt?: unknown) => {
  const url = safeMediaUrl(src)
  return url ? image(url, { variant, description: str(alt).trim() || undefined }) : icon(fallback)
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
    case 'money':
      return fmtMoney(value)
    case 'number':
      return n == null ? str(value) : fmtQty(n)
    case 'percent':
      return n == null ? str(value) : fmtPct(n)
    case 'date':
    case 'datetime': {
      const d = new Date(str(value))
      if (isNaN(d.getTime())) return str(value)
      const { timeZone, tag } = drawnDates()
      return format === 'date'
        ? d.toLocaleDateString(tag, { day: 'numeric', month: 'short', year: 'numeric', timeZone })
        : d.toLocaleString(tag, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone })
    }
    default:
      return str(value)
  }
}

// ── Lists and tables ─────────────────────────────────────────────────────────

const pairRow = (key: unknown, value: Node) => row([weighted(caption(key), 1), weighted(value, 2)], { align: 'start' })

/** Hands out "Details" Modals until the block's share of the component limit is used; `used` is what its rows already take. */
function detailsMaker(used = 0) {
  let left = Math.min(DETAILS_BUDGET, Math.max(0, 760 - used))
  return (details: unknown, url: string | null, name: unknown): Node | null => {
    const pairs = arr<any>(obj(details).pairs).filter(p => p?.key).slice(0, DETAILS_PAIRS)
    if (!pairs.length) return null
    const shown = str(name).trim()
    const trigger = button('Details', event('open_modal'), { variant: 'borderless', label: shown ? `Details: ${shown}` : undefined })
    const node = modal(trigger, col([list(pairs.map(p => pairRow(p.key, plain(p.value)))), url ? button('Open', openUrl(url), { variant: 'primary' }) : null]))
    const size = countNodes(node)
    if (size > left) return null
    left -= size
    return node
  }
}

function tableNode(b: Record<string, any>): Node {
  const headers = arr<unknown>(b.headers)
  const rows = arr<unknown[]>(b.rows).filter(Array.isArray)
  const details = arr<any>(b.details)
  const hasDetails = details.some(d => arr(obj(d).pairs).length)
  const width = Math.min(12, Math.max(headers.length, ...rows.slice(0, ROWS_MAX).map(r => r.length), 1))
  const max = Math.min(ROWS_MAX, Math.floor((CELLS_MAX - (hasDetails ? DETAILS_BUDGET : 0)) / (width + 1)))
  const detailsFor = detailsMaker()
  // The Details column is as narrow as a cell may be.
  const cells = (values: unknown[], make: (v: unknown) => Node, extra?: Node | null) =>
    row(
      [...Array.from({ length: width }, (_, i) => weighted(make(values[i] ?? ''), 1)), hasDetails ? weighted(col([extra]), 0.1) : null],
      { align: 'start' }
    )
  return col([
    list(
      [
        headers.length ? cells(headers, v => text(bold(v), { caption: true })) : null,
        headers.length ? divider() : null,
        ...rows.slice(0, max).map((r, i) =>
          cells(r, v => plain(v), detailsFor(details[i], linkOf(obj(details[i]).href, obj(details[i]).entity), r[0]))
        ),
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
  const detailsFor = detailsMaker(12 * Math.min(LIST_MAX, arr(b.products).length))
  return capped(
    arr<any>(b.products),
    p => {
      const price = parseNumber(p?.price)
      return card(
        row(
          [
            thumb(p?.image_url, 'shoppingCart', 'smallFeature', p?.name),
            weighted(
              col([
                linked(text(bold(p?.name)), entityPath('product', p?.id)),
                p?.sku ? text(code(p.sku), { caption: true }) : null,
                row([text(price == null || price <= 0 ? 'Price on request' : fmtMoney(price)), stockText(obj(p))], { justify: 'spaceBetween' }),
                p?.subtitle ? caption(p.subtitle) : null,
                detailsFor(p?.details, entityPath('product', p?.id), p?.name),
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

function recordRow(o: { icon: string; title: unknown; url: string | null; detail: string[]; value?: string; details?: Node | null }): Node {
  return card(
    row(
      [
        icon(o.icon),
        weighted(col([linked(text(bold(o.title)), o.url), o.detail.length ? caption(o.detail.join(' · ')) : null]), 1),
        o.value ? text(bold(o.value)) : null,
        o.details,
      ],
      { align: 'center' }
    )
  )
}

const ordersNode = (b: Record<string, any>) => {
  const detailsFor = detailsMaker(10 * Math.min(LIST_MAX, arr(b.orders).length))
  return capped(arr<any>(b.orders), o =>
    recordRow({
      icon: 'shoppingCart',
      title: [o?.order_number, o?.customer_name].filter(Boolean).join(' · '),
      url: entityPath('order', o?.id),
      detail: [str(o?.status), o?.created_at ? formatValue(o.created_at, 'date') : ''].filter(Boolean),
      value: o?.total !== undefined ? fmtMoney(o.total) : undefined,
      details: detailsFor(o?.details, entityPath('order', o?.id), o?.order_number),
    })
  )
}

const customersNode = (b: Record<string, any>) => {
  const detailsFor = detailsMaker(10 * Math.min(LIST_MAX, arr(b.customers).length))
  return capped(arr<any>(b.customers), c =>
    recordRow({
      icon: 'person',
      title: c?.name || c?.email,
      url: entityPath('customer', c?.id),
      detail: [str(c?.email), str(c?.phone), c?.total_orders !== undefined ? `${c.total_orders} orders` : ''].filter(Boolean),
      value: c?.lifetime_value !== undefined ? fmtMoney(c.lifetime_value) : undefined,
      details: detailsFor(c?.details, entityPath('customer', c?.id), c?.name || c?.email),
    })
  )
}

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
      img ? image(img, { variant: 'icon', description: str(it.title).trim() || undefined }) : null,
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
      thumb(c.image_url, RECORD_ICON[kind] ?? (stats.length ? 'info' : 'folder'), 'avatar', c.title),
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
    s += ` × ${fmtMoney(rate)}${!note ? '' : /^per\s+/i.test(note) ? `/${note.replace(/^per\s+/i, '')}` : ` ${note}`}`
  }
  const disc = parseNumber(l.discountPct)
  const tax = parseNumber(l.taxPct)
  if (disc != null && disc > 0) s += ` · ${fmtPct(disc)} off`
  if (tax != null) s += ` · ${drawnAbroad() ? 'tax' : 'GST'} ${fmtPct(tax)}`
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
      text(bold(fmtMoney(l.amount))),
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
              row([t?.emphasis ? text(bold(t.key)) : caption(t?.key), text(t?.emphasis ? bold(fmtMoney(t.value)) : esc(fmtMoney(t?.value)))], {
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

export const FORM_INPUTS = ['text', 'long_text', 'number', 'email', 'phone', 'checkbox', 'choice', 'multi_choice', 'date', 'time', 'datetime', 'slider']

// Indian mobile: 10 digits starting 6-9, with an optional +91. In the A2UI portable regex dialect.
const PHONE_PATTERN = '^(\\+91[ -]?)?[6-9][0-9]{9}$'
// Abroad: + and the country code, then the number; spaces or dashes between digits.
const INTL_PHONE_PATTERN = '^\\+[1-9]([ -]?[0-9]){6,14}$'
const TEXTUAL = ['text', 'long_text', 'number', 'email', 'phone']
const LENGTHY = ['text', 'long_text', 'email', 'phone']

const portable = (p: unknown) => (typeof p === 'string' && p ? (analyzeRegex(p).ok ? p : null) : null)
const count = (v: unknown) => {
  const n = parseNumber(v)
  return n != null && Number.isInteger(n) && n >= 0 && n <= 5000 ? n : undefined
}
const rangeText = (min?: number, max?: number) =>
  min != null && max != null ? `between ${min} and ${max}` : min != null ? `at least ${min}` : `at most ${max}`

/** A field's checks beyond "required": each passes while the field is empty, so only a typed value can fail. */
function fieldChecks(f: Record<string, any>, type: string, path: string, label: string): unknown[] {
  const out: unknown[] = []
  const pattern = TEXTUAL.includes(type) ? portable(f.pattern) : null
  if (type === 'email') out.push(filledCheck(path, 'email', {}, `${label} must be a valid email address`))
  if (pattern) out.push(filledCheck(path, 'regex', { pattern }, `${label} has the wrong format`))
  else if (type === 'phone' && drawnAbroad()) out.push(filledCheck(path, 'regex', { pattern: INTL_PHONE_PATTERN }, `${label} must be a phone number with + and its country code`))
  else if (type === 'phone') out.push(filledCheck(path, 'regex', { pattern: PHONE_PATTERN }, `${label} must be a 10-digit mobile number`))

  if (LENGTHY.includes(type)) {
    const min = count(f.min_length)
    const max = count(f.max_length)
    if ((min != null || max != null) && !(min != null && max != null && min > max)) {
      const need = min != null && max != null ? `${min} to ${max}` : min != null ? `at least ${min}` : `at most ${max}`
      out.push(filledCheck(path, 'length', { min, max }, `${label} must be ${need} characters`))
    }
  }
  if (type === 'number') {
    const min = parseNumber(f.min) ?? undefined
    const max = parseNumber(f.max) ?? undefined
    if ((min != null || max != null) && !(min != null && max != null && min > max)) {
      out.push(filledCheck(path, 'numeric', { min, max }, `${label} must be ${rangeText(min, max)}`))
    }
  }
  return out
}

/** The card every answerable block shares: its inputs, then one button whose answers go back as the admin's next message. */
function answerCard(b: Record<string, any>, inputs: Node[], send: Record<string, unknown>, checks: unknown[] = [], kind?: string): Node {
  const intent = str(b.intent || b.title || 'Details')
  return card(
    col([
      b.title ? text(bold(b.title)) : null,
      b.note ? caption(b.note) : null,
      ...inputs,
      button(str(b.submit_label || 'Continue'), event('submit_form', { intent, ...(kind ? { kind } : {}), ...send }), { variant: 'primary', checks }),
    ])
  )
}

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
    const rules = [...(f.required && type !== 'checkbox' && type !== 'slider' ? [requiredCheck(path, `${label} is required`)] : []), ...fieldChecks(f, type, path, label)]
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

  return answerCard(b, inputs, { labels, ...context }, checks)
}

/** Ticks the admin confirms (a packing list, launch steps, what a campaign includes). */
function checklistNode(b: Record<string, any>, data: Data, key: string): Node | null {
  const items = arr<any>(b.items).filter(i => i?.label).slice(0, CHECKLIST_MAX)
  if (!items.length) return null
  const values: Data = {}
  data[key] = values
  const context: Record<string, unknown> = {}
  const boxes = items.map((it, i) => {
    values[`f${i}`] = it.checked === true || it.checked === 'true'
    context[`f${i}`] = bind(`/${key}/f${i}`)
    return el('CheckBox', { label: str(it.label), value: bind(`/${key}/f${i}`) })
  })
  return answerCard(b, boxes, { labels: items.map(i => str(i.label)), ...context }, [], 'checklist')
}

const clamp = (n: number, min: number, max?: number) => Math.min(max ?? Infinity, Math.max(min, n))

/** A number per row to adjust before the agent proposes a change; it only reports the numbers back. */
function quantitiesNode(b: Record<string, any>, data: Data, key: string): Node | null {
  const items = arr<any>(b.items).filter(i => i?.label).slice(0, QUANTITIES_MAX)
  if (!items.length) return null
  const values: Data = {}
  data[key] = values
  const context: Record<string, unknown> = {}
  const checks: unknown[] = []
  const labels: string[] = []
  const units: string[] = []

  const rows = items.map((it, i) => {
    const path = `/${key}/f${i}`
    const label = str(it.label)
    const unit = str(it.unit).trim()
    const min = parseNumber(it.min) ?? 0
    const top = parseNumber(it.max)
    const max = top != null && top >= min ? top : undefined
    const start = clamp(parseNumber(it.value) ?? min, min, max)
    const step = parseNumber(it.step)
    const steps = step && step > 0 && max != null ? Math.round((max - min) / step) : 0
    const name = unit ? `${label} (${unit})` : label
    labels.push(it.sublabel ? `${label} (${str(it.sublabel)})` : label)
    units.push(unit)
    context[`f${i}`] = bind(path)

    let control: Node
    if (max != null && max <= 50) {
      values[`f${i}`] = start
      control = el('Slider', { value: bind(path), min, max, steps: steps >= 1 && steps <= 500 ? steps : undefined })
    } else {
      values[`f${i}`] = str(start)
      const rules = [filledCheck(path, 'numeric', { min, max }, `${label} must be ${rangeText(min, max)}`)]
      checks.push(...rules)
      control = el('TextField', { label: '', value: bind(path), variant: 'number', '@checks': rules })
    }
    return col([
      row(
        [
          weighted(col([linked(text(bold(label)), linkOf(it.href, it.entity)), it.sublabel ? caption(it.sublabel) : null]), 1),
          unit ? caption(unit) : null,
        ],
        { align: 'start' }
      ),
      labelled(control, name),
    ])
  })
  return answerCard(b, [sections(rows) as Node], { labels, units, ...context }, checks, 'quantities')
}

const isoDay = (v: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(str(v).trim()) ? str(v).trim() : '')
const PRESET_UNIT: Record<string, string> = { d: 'day', w: 'week', m: 'month' }

function presetOption(p: unknown): { label: string; value: string } | null {
  if (typeof p === 'string') {
    const m = /^(\d{1,3})([dwm])$/i.exec(p.trim())
    if (!m || !Number(m[1])) return null
    const label = `Last ${Number(m[1]) === 1 ? '' : `${Number(m[1])} `}${PRESET_UNIT[m[2].toLowerCase()]}${Number(m[1]) === 1 ? '' : 's'}`
    return { label, value: label }
  }
  const label = str(obj(p).label).trim()
  return label ? { label, value: label } : null
}

/** A period (and optional filters) for a report; the choice goes back as the admin's next message. */
function dateRangeNode(b: Record<string, any>, data: Data, key: string): Node {
  const presets = arr<unknown>(b.presets).map(presetOption).filter(Boolean).slice(0, PRESETS_MAX) as Array<{ label: string; value: string }>
  const filters = arr<any>(b.filters)
    .map(f => ({ label: str(f?.label), options: arr<any>(f?.options).map(o => (typeof o === 'object' && o ? str(o.label ?? o.value) : str(o))).filter(Boolean) }))
    .filter(f => f.label && f.options.length)
    .slice(0, FILTERS_MAX)
  const values: Data = { f0: isoDay(b.from), f1: isoDay(b.to) }
  data[key] = values
  const path = (i: number) => `/${key}/f${i}`
  const labels = [str(b.from_label) || 'From', str(b.to_label) || 'To']
  const context: Record<string, unknown> = { f0: bind(path(0)), f1: bind(path(1)) }
  const inputs: Node[] = [
    row(
      [
        weighted(el('DateTimeInput', { label: labels[0], value: bind(path(0)), enableDate: true, enableTime: false }), 1),
        weighted(el('DateTimeInput', { label: labels[1], value: bind(path(1)), enableDate: true, enableTime: false }), 1),
      ],
      { align: 'start' }
    ),
  ]
  const picker = (i: number, options: Array<{ label: string; value: string }>, label?: string) => {
    values[`f${i}`] = []
    context[`f${i}`] = bind(path(i))
    return el('ChoicePicker', {
      label,
      variant: 'mutuallyExclusive',
      options,
      value: bind(path(i)),
      displayStyle: options.length <= 6 ? 'chips' : undefined,
      filterable: options.length > 8 ? true : undefined,
    })
  }
  if (presets.length) {
    labels.push('Period')
    inputs.push(picker(2, presets))
  }
  for (const f of filters) {
    labels.push(f.label)
    inputs.push(picker(labels.length - 1, f.options.map(o => ({ label: o, value: o })), f.label))
  }
  const dates = call('and', { values: [call('required', { value: bind(path(0)) }), call('required', { value: bind(path(1)) })] })
  const condition = presets.length ? call('or', { values: [dates, call('required', { value: bind(path(2)) })] }) : dates
  return answerCard(b, inputs, { labels, ...context }, [{ condition, message: `${str(b.title || b.intent || 'Period')} is required` }], 'date_range')
}

// ── Gallery, timeline, compare ───────────────────────────────────────────────

/** Images a tool returned, side by side; tapping one opens it large. */
function galleryNode(b: Record<string, any>): Node | null {
  const pics = arr<any>(b.images)
    .map(im => ({ im: obj(im), url: safeMediaUrl(obj(im).url) }))
    .filter(p => p.url)
    .slice(0, GALLERY_MAX)
  if (!pics.length) return null
  const title = str(b.title).trim()
  return col([
    title ? text(bold(title)) : null,
    hlist(
      pics.map(({ im, url }, i) => {
        const cap = str(im.caption).trim()
        const name = cap || (title ? `${title} ${i + 1}` : '')
        const open = linkOf(im.href, im.entity)
        const opener = button(image(url!, { variant: 'mediumFeature', description: name || undefined }), event('open_modal'), { variant: 'borderless', label: name })
        const large = image(url!, { variant: 'largeFeature', fit: 'contain', description: name || undefined })
        return col([modal(opener, col([large, cap ? plain(cap) : null, open ? button('Open', openUrl(open), { variant: 'primary' }) : null])), cap ? caption(cap) : null])
      })
    ),
  ])
}

/** When something happened, as a formatDate call on the store's clock (Text reads it); the raw text when it is not a date. */
function whenNode(at: unknown): Node | null {
  const raw = str(at).trim()
  if (!raw) return null
  const format = (value: string, pattern: string) => text(call('formatDate', { value, format: pattern }), { caption: true })
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return format(raw, 'd MMM yyyy')
  const d = new Date(raw)
  const year = d.getUTCFullYear()
  if (isNaN(d.getTime()) || year < 1970 || year > 2100) return caption(raw)
  return format(drawnClock(d), 'd MMM yyyy, h:mm a')
}

/** What happened, in the order given: an icon, the event and when, with a Divider between events. */
function timelineNode(b: Record<string, any>): Node | null {
  const events = arr<any>(b.events).filter(e => e && (e.title || e.detail)).slice(0, LIST_MAX)
  if (!events.length) return null
  return col([
    b.title ? text(bold(b.title)) : null,
    sections(
      events.map(e => {
        const tone = toneOf(e.tone)
        return row(
          [
            icon(RECORD_ICON[str(e.icon)] ?? TONE_ICON[tone ?? 'neutral'], tone ? { tone } : undefined),
            weighted(col([linked(text(bold(e.title || e.detail)), linkOf(e.href, e.entity)), e.title && e.detail ? caption(e.detail) : null, whenNode(e.at)]), 1),
          ],
          { align: 'start' }
        )
      })
    ),
  ])
}

/** Two to four records side by side; the columns wrap on a narrow screen. */
function compareNode(b: Record<string, any>): Node | null {
  const cards = arr<any>(b.items).filter(c => c?.title).slice(0, COMPARE_MAX)
  return cards.length ? el('Row', { children: cards.map(c => weighted(recordNode(c), 1)), align: 'start' }, { layout: 'compare' }) : null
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
            thumb(b.image_url, 'photo', 'smallFeature', b.title),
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
    case 'checklist':
      return depth === 0 ? checklistNode(b, data, key) : null
    case 'quantities':
      return depth === 0 ? quantitiesNode(b, data, key) : null
    case 'date_range':
      return depth === 0 ? dateRangeNode(b, data, key) : null
    case 'gallery':
      return galleryNode(b)
    case 'timeline':
      return timelineNode(b)
    case 'compare':
      return compareNode(b)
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

// What the admin answers once: each gets a surface of its own, so answering one does not lock another.
const ANSWERABLE = new Set(['form', 'checklist', 'quantities', 'date_range', 'choice_picker'])

/**
 * Turns blocks into what the chat draws: runs of blocks become one A2UI surface each, the quotation
 * resolver stays a block (see infra/docs/adr/0003-admin-agent.md), surfaces already built pass through.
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
    const answerable = ANSWERABLE.has(str(type))
    if (answerable) flush()
    let node: Node | null = null
    try {
      node = blockToNode(block, data, `b${i}`)
    } catch {
      node = caption('This block could not be shown')
    }
    if (node) nodes.push(node)
    if (answerable) flush()
  })
  flush()
  return out
}
