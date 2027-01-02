// The render_ui tool: what the model may ask the chat to draw. It either names compact blocks
// (compiled to A2UI here) or composes an A2UI surface whose data comes from real tool results.

import { currencySymbol, INDIA_REGION } from '@jeffi/i18n'
import type { PromptLocale } from '@/lib/ai/prompt-locale'
import type { DrawRegion } from '@/lib/admin-agent/format'
import type { AiToolDef } from '@/lib/shared/ai-client'
import { stripSensitive } from '../tool-envelope'
import { surface } from './build'
import type { DisplayBlock } from './from-blocks'
import type { A2uiComponent } from './protocol'
import { checkedBlocks } from './server'
import { listedIn, validateSurface } from './validate'

export const UI_BLOCK_TYPES = [
  'heading',
  'text',
  'kv_pairs',
  'table',
  'product_grid',
  'order_list',
  'customer_list',
  'callout',
  'link_button',
  'image_card',
  'code_block',
  'card',
  'cards',
  'choice_picker',
  'form',
  'tabs',
  'media',
  'gallery',
  'timeline',
  'checklist',
  'quantities',
  'date_range',
  'compare',
]

// The store's currency, phone form, tax-ID name and carrier; an Indian store's are the words the model has always had.
interface Words {
  sign: string
  code: string
  money: string
  phone: string
  taxId: string
  carrier: string
}

/** The blocks render_ui_more describes; render_ui draws them all the same. */
const MORE_TYPES = ['heading', 'text', 'kv_pairs', 'link_button', 'image_card', 'code_block', 'tabs', 'media', 'gallery', 'timeline', 'checklist', 'quantities', 'date_range', 'compare']

const describe = (w: Words) =>
  'Show interactive UI to the admin below your reply (drawn with A2UI components). ' +
  'Use this for any list or record instead of markdown tables or long bullet lists. Pass "blocks" (preferred). Block shapes:\n' +
  '- {"type":"table","headers":["Col1","Col2"],"rows":[["a","b"]]}\n' +
  '- {"type":"product_grid","products":[{"id":"<uuid>","name":"Name","sku":"SKU","price":1234,"stock_status":"In Stock","inventory_qty":5,"image_url":"..."}]}\n' +
  '- {"type":"order_list","orders":[{"id":"<uuid>","order_number":"ORD-001","status":"shipped","total":5000,"created_at":"...","customer_name":"..."}]}\n' +
  '- {"type":"customer_list","customers":[{"id":"<uuid>","email":"x@y.com","name":"Name","total_orders":3,"lifetime_value":12000}]}\n' +
  '- {"type":"callout","tone":"info|warn|error|success","title":"...","message":"..."}\n' +
  '- {"type":"card", ...} for ONE record or summary of anything else (invoice, quotation, coupon, campaign, supplier, ' +
  'an order or customer in detail, KPIs). Every key except title is optional: ' +
  '{"type":"card","title":"INV-0042","subtitle":"Acme Traders","eyebrow":"Invoice","icon":"invoice",' +
  '"entity":{"kind":"invoice","id":"<uuid>"},"tone":"warn","badges":[{"label":"Overdue","tone":"danger"}],' +
  `"stats":[{"label":"Total","value":24975,"format":"${w.money}"},{"label":"Paid","value":10000,"format":"${w.money}","delta":-12,"hint":"vs last month"}],` +
  '"fields":[{"label":"Due","value":"2026-11-05","format":"date"},{"label":"Customer","value":"Acme","entity":{"kind":"customer","id":"<uuid>"}}],' +
  `"items":[{"title":"Drill 13mm","subtitle":"5 box × 10 pcs","value":4995,"format":"${w.money}","entity":{"kind":"product","id":"<uuid>"}}],` +
  '"progress":{"label":"Collected","value":10000,"max":24975},"note":"Due in 7 days.",' +
  '"actions":[{"label":"Open invoice","entity":{"kind":"invoice","id":"<uuid>"},"primary":true},{"label":"Draft a reminder","prompt":"Draft a payment reminder for INV-0042"}]}\n' +
  `  formats: ${w.money}|number|percent|date|datetime|text; tones: neutral|info|success|warn|danger; entity kinds: ` +
  'product, order, customer, invoice, quotation, coupon, supplier, rfq, category, brand, campaign (id = kind slug); ' +
  'icons: those kinds plus payment, shipment, email, report, inventory, alert. href only for app paths ("/admin/...") or https URLs. ' +
  'An action with "prompt" sends that text as the admin\'s next message; it never changes data itself.\n' +
  '- {"type":"cards","layout":"grid|list","cards":[<card without "type">, ...]} for several such records.\n' +
  '- {"type":"choice_picker","choice_kind":"customer","note":"...","options":[{"id":"<id>","label":"...","sublabel":"..."}]} to ask which of several matches.\n' +
  '- {"type":"form","title":"New coupon","intent":"Create a coupon","submit_label":"Continue","fields":[' +
  '{"label":"Code","input":"text","required":true},{"label":"Type","input":"choice","options":["percentage","fixed"]},' +
  '{"label":"Value","input":"number","min":1,"max":100},{"label":"Expires","input":"date"},{"label":"First order only","input":"checkbox"}]} ' +
  'to collect several details before proposing a change; the answers return as the admin\'s next message. ' +
  'inputs: text|long_text|number|email|phone|checkbox|choice|multi_choice|date|time|datetime|slider (slider takes min, max); "value" prefills; ' +
  `number takes min, max; text, long_text, email, phone take min_length, max_length; text, number, email, phone take "pattern" (a simple regex, no lookbehind or backreferences); phone is checked as ${w.phone}.\n` +
  `table, order_list, customer_list and product_grid rows may carry "details":{"pairs":[{"key":"${w.taxId}","value":"..."}]} (table: a "details" array parallel to "rows", each may add "entity"), shown in a Details popup.\n` +
  `IDs must be real UUIDs from tool output (they become links). Numbers raw: price 1234, not "${w.sign}1,234". ` +
  'Web URLs are dropped unless a tool returned them. More blocks are in render_ui_more: ' + MORE_TYPES.join(', ') + '.'

const INDIA_WORDS: Words = { sign: currencySymbol(INDIA_REGION.currency), code: INDIA_REGION.currency, money: 'inr', phone: 'an Indian mobile', taxId: 'GSTIN', carrier: 'Delhivery' }
const DESCRIPTION = describe(INDIA_WORDS)

// The rest of the blocks and free surfaces, read only when an answer needs one.
const describeMore = (w: Words) =>
  'render_ui with the rest of its blocks and with surfaces of your own. Same rules and the same "blocks" input; the everyday blocks work here too. More block shapes:\n' +
  '- {"type":"heading","value":"Title","level":2}\n' +
  '- {"type":"text","value":"...","weight":"normal|bold|muted"}\n' +
  '- {"type":"kv_pairs","pairs":[{"key":"Status","value":"Active"}]}\n' +
  '- {"type":"link_button","label":"Open orders","href":"/admin/orders"}\n' +
  '- {"type":"checklist","title":"Pack order ORD-7","intent":"Packing","items":[{"label":"Invoice inside","checked":true},{"label":"Fragile tape"}]} for ticks the admin confirms; ticked and unticked return as the next message.\n' +
  '- {"type":"quantities","title":"Restock","intent":"Restock quantities","items":[{"label":"Drill 13mm","sublabel":"SKU-1","entity":{"kind":"product","id":"<uuid>"},"value":20,"min":0,"max":500,"unit":"pcs"}]} to adjust a number per row before you propose a change (a slider when max is 50 or less); the numbers return as the next message and nothing is written.\n' +
  '- {"type":"date_range","title":"Sales report","intent":"Report period","from":"2026-11-01","to":"2026-11-30","presets":["7d","30d","90d"],"filters":[{"label":"Channel","options":["Store","Amazon"]}]} to pick a period (presets: Nd|Nw|Nm, or {"label":"..."}) and optional filters for a report.\n' +
  '- {"type":"tabs","tabs":[{"title":"Orders","blocks":[...]},{"title":"Invoices","blocks":[...]}]} for related views.\n' +
  '- {"type":"media","kind":"audio|video","url":"https://...","title":"...","poster_url":"..."} to play a file a tool returned.\n' +
  '- {"type":"gallery","title":"Photos","images":[{"url":"https://...","caption":"Front","entity":{"kind":"product","id":"<uuid>"}}]} for images a tool returned; tapping one opens it large.\n' +
  `- {"type":"timeline","title":"Order history","events":[{"at":"2026-11-02T10:30:00Z","title":"Shipped","detail":"Via ${w.carrier}","tone":"success","icon":"shipment"}]} for what happened, in order (status history, scans, sends).\n` +
  '- {"type":"compare","items":[<card without "type">, ...]} for two to four records side by side.\n' +
  'Only for a layout the blocks cannot express, pass "surface" instead: an A2UI v1.0 basic-catalog surface ' +
  '{"components":[{"id":"root","component":"Column","children":["t"]},{"id":"t","component":"Text","text":{"@path":"/title"}}],' +
  '"data":{"title":"..."},"data_from":{"result":"<tool name>"}}. Exactly one component has id "root"; every id referenced must exist and every component be used. ' +
  'Components: Text{text,variant?:caption|body}, Image{url,description?}, Icon{name}, Video{url}, AudioPlayer{url}, ' +
  'Row|Column{children,justify?,align?}, List{children: ids or {componentId,path}, direction?}, Card{child}, Tabs{tabs:[{title,child}]}, ' +
  'Modal{trigger,content}, Divider, Button{child,variant?,action}, TextField{label,value}, CheckBox{label,value}, ' +
  'ChoicePicker{label?,options:[{label,value}],value}, Slider{label?,min?,max,value}, DateTimeInput{label?,value,enableDate?,enableTime?}. ' +
  `A value may be {"@path":"/key"} or {"@call":"formatCurrency","args":{"value":{"@path":"total"},"currency":"${w.code}"}}. ` +
  'Button action: {"event":{"name":"send_message","context":{"text":"..."}}} or {"functionCall":{"@call":"openUrl","args":{"url":"/admin/..."}}}. ' +
  '"data_from" fills /result with that tool\'s result from this turn, so you never retype rows; lists of records are arrays of objects there, whatever you were shown.'

const BLOCKS = {
  type: 'array',
  description: 'Blocks to render, in order.',
  items: { type: 'object', properties: { type: { type: 'string', enum: UI_BLOCK_TYPES } }, required: ['type'] },
}

export const RENDER_UI_TOOL: AiToolDef = {
  type: 'function',
  function: {
    name: 'render_ui',
    description: DESCRIPTION,
    parameters: { type: 'object', properties: { blocks: BLOCKS } },
  },
}

export const RENDER_UI_MORE_TOOL: AiToolDef = {
  type: 'function',
  function: {
    name: 'render_ui_more',
    description: describeMore(INDIA_WORDS),
    parameters: {
      type: 'object',
      properties: {
        blocks: BLOCKS,
        surface: {
          type: 'object',
          description: 'An A2UI surface of your own, instead of blocks.',
          properties: { components: { type: 'array', items: { type: 'object' } }, data: { type: 'object' }, data_from: { type: 'object' } },
        },
      },
    },
  },
}

/** Both names draw; the second only carries more of the manual. */
export const isRenderUi = (name: string): boolean => name === 'render_ui' || name === 'render_ui_more'

/** The drawing tools as the store's assistant has them: abroad, amounts in the store's currency and phones in international form. */
export function renderUiTools(loc: Pick<PromptLocale, 'isIndia' | 'currency' | 'sign'>): AiToolDef[] {
  if (loc.isIndia) return [RENDER_UI_TOOL, RENDER_UI_MORE_TOOL]
  const w: Words = { sign: loc.sign, code: loc.currency, money: 'money', phone: 'a phone number with + and its country code', taxId: 'Tax ID', carrier: 'the carrier' }
  const as = (t: AiToolDef, description: string): AiToolDef => ({ ...t, function: { ...t.function, description } })
  return [as(RENDER_UI_TOOL, describe(w)), as(RENDER_UI_MORE_TOOL, describeMore(w))]
}

export interface RenderContext {
  /** This turn's successful tool results, by tool name (the last call of each). */
  results: Map<string, unknown>
  /** Text a surface may take web URLs from. */
  sources: string
  /** The store's region, so amounts and dates read in its currency and zone; India's when absent. */
  region?: DrawRegion
}

interface CallLike {
  tool: string
  output: unknown
  isError?: boolean
}

// Errors and render_ui's own results echo model input, so they never count as a source.
const returned = (calls: CallLike[]) => calls.filter(c => c && c.tool !== 'render_ui' && !c.isError)

export function renderContext(calls: CallLike[], earlier: CallLike[], userMessage: string, region?: DrawRegion): RenderContext {
  return {
    results: new Map(returned(calls).map(c => [c.tool, c.output])),
    sources: [userMessage, ...returned([...earlier, ...calls]).map(c => JSON.stringify(c.output ?? null))].join('\n'),
    ...(region ? { region } : {}),
  }
}

const obj = (v: unknown): Record<string, any> => {
  if (typeof v === 'string') {
    try {
      return obj(JSON.parse(v))
    } catch {
      return {}
    }
  }
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, any>) : {}
}

/** Keeps the block types the model may use (so never a resolver, a preview or a ready-made surface). */
function modelBlocks(blocks: unknown, depth = 0): Record<string, unknown>[] {
  return (Array.isArray(blocks) ? blocks : []).flatMap((b: any) => {
    if (!b || typeof b !== 'object' || !UI_BLOCK_TYPES.includes(b.type)) return []
    if (b.type !== 'tabs') return [b]
    if (depth || !Array.isArray(b.tabs)) return []
    return [{ ...b, tabs: b.tabs.map((t: any) => ({ title: t?.title, blocks: modelBlocks(t?.blocks, 1) })) }]
  })
}

const URL_KEYS = new Set(['image_url', 'poster_url', 'url', 'href'])

function dropUnknownUrls(value: unknown, sources: string, dropped: string[]): unknown {
  if (Array.isArray(value)) return value.map(v => dropUnknownUrls(v, sources, dropped))
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => {
      const url = URL_KEYS.has(k) && typeof v === 'string' ? v.trim() : ''
      if (/^https?:/i.test(url) && !listedIn(sources, url)) {
        dropped.push(url.slice(0, 80))
        return [k, undefined]
      }
      return [k, dropUnknownUrls(v, sources, dropped)]
    })
  )
}

function composedSurface(input: Record<string, any>, ctx: RenderContext): { block?: DisplayBlock; errors: string[] } {
  if (!Array.isArray(input.components) || !input.components.length) return { errors: ['surface.components is required'] }
  const data: Record<string, unknown> = { ...obj(input.data) }
  for (const [key, tool] of Object.entries(obj(input.data_from))) {
    if (!ctx.results.has(String(tool))) return { errors: [`data_from: no result from ${String(tool)} in this turn`] }
    const out = ctx.results.get(String(tool)) as { data?: unknown } | null
    data[key] = stripSensitive(out?.data ?? out)
  }
  const messages = surface({ kind: 'model', origin: 'model', components: input.components as A2uiComponent[], data })
  const errors = validateSurface(messages, { sources: ctx.sources })
  return errors.length ? { errors } : { block: { type: 'a2ui', surfaceId: messages[0].createSurface!.surfaceId, messages }, errors }
}

/** render_ui input as validated surfaces; `errors` go back to the model so it can correct itself. */
export function renderUi(input: unknown, ctx: RenderContext): { blocks: DisplayBlock[]; errors: string[] } {
  const args = obj(input)
  const asked = Array.isArray(args.blocks) ? args.blocks : []
  const allowed = modelBlocks(asked)
  const errors: string[] = []
  if (allowed.length < asked.length) errors.push(`${asked.length - allowed.length} block(s) of an unknown type were skipped`)
  const dropped: string[] = []
  const clean = dropUnknownUrls(allowed, ctx.sources, dropped) as unknown[]
  if (dropped.length) errors.push(`Removed URLs no tool returned: ${dropped.slice(0, 3).join(', ')}`)

  const checked = checkedBlocks(clean, 'model', ctx.sources, ctx.region)
  const blocks = checked.blocks
  errors.push(...checked.errors)

  if (args.surface !== undefined) {
    const composed = composedSurface(obj(args.surface), ctx)
    if (composed.block) blocks.push(composed.block)
    errors.push(...composed.errors)
  }
  return { blocks, errors: errors.slice(0, 8) }
}
