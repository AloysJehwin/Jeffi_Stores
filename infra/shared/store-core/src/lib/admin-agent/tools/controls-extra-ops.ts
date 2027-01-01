import { queryMany } from '@/lib/shared/db'
import { round2 } from '@/lib/catalog/gst'
import { ALLOWED_GST_RATES } from '@/lib/catalog/product-validation'
import { STOCK_CHOICES, parseStockLevels, type StockLevels } from '@/lib/catalog/stock-controls'
import { stockFollowsInventory } from '@/lib/orders/placement'
import { PACKAGE_TYPE_LABELS } from '@/lib/shipping/shipping'

// The Controls operations of admin-service's bulk-ops.ts, for the assistant: same value rules, so a proposal
// that would be refused there is refused here. On approval they go through /api/admin/controls like the
// older ones (controls:write, before-snapshot, Controls → History, rollback).

type Row = Record<string, any>

export interface ExtraOp {
  label: string
  /** SELECT expressions the preview reads (products aliased p). */
  columns: string[]
  /** The API value and how to show it; '' clears a clearable field. */
  parse: (input: Record<string, unknown>) => Promise<{ value: unknown; label: string }> | { value: unknown; label: string }
  now: (r: Row) => string
  after?: (value: unknown, r: Row) => string
  /** The product already has this value, or the operation skips it. */
  same: (value: unknown, r: Row) => boolean
  /** Also applies to variants and sub-variants (set_package follows inherit_to_variants). */
  variants?: boolean
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const text = (v: unknown) => (typeof v === 'string' ? v.trim() : typeof v === 'number' || typeof v === 'boolean' ? String(v) : '')
const inr = (n: number) => `₹${n.toFixed(2)}`
const fail = (m: string): never => {
  throw new Error(m)
}

function num(v: unknown): number {
  const s = text(v).replace(/[₹,%\s]/g, '')
  return /^-?(\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : NaN
}

function flag(v: unknown): boolean | null {
  if (typeof v === 'boolean') return v
  const s = text(v).toLowerCase()
  if (['true', 'yes', 'on', '1'].includes(s)) return true
  if (['false', 'no', 'off', '0'].includes(s)) return false
  return null
}

function objectOf(v: unknown, what: string): Record<string, unknown> {
  let o = v
  if (typeof o === 'string') {
    try {
      o = JSON.parse(o)
    } catch {
      o = null
    }
  }
  if (!o || typeof o !== 'object' || Array.isArray(o)) return fail(`${what} needs an object.`)
  return o as Record<string, unknown>
}

const unitsOf = (n: number, unit?: string) => (unit ? `${n} ${unit}` : String(n))
const yesNo = (v: unknown) => (v === true ? 'yes' : v === false ? 'no' : '—')

export async function resolveRef(table: 'brands' | 'categories', raw: string): Promise<{ id: string; name: string }> {
  const noun = table === 'brands' ? 'brand' : 'category'
  let rows = await queryMany<{ id: string; name: string }>(
    UUID_RE.test(raw)
      ? `SELECT id::text, name FROM ${table} WHERE id = $1::uuid`
      : `SELECT id::text, name FROM ${table} WHERE lower(btrim(name)) = lower($1) OR slug = lower($1) ORDER BY name LIMIT 6`,
    [raw]
  )
  if (!rows.length && !UUID_RE.test(raw)) {
    rows = await queryMany<{ id: string; name: string }>(
      `SELECT id::text, name FROM ${table} WHERE strpos(lower(name), lower($1)) > 0 ORDER BY name LIMIT 6`,
      [raw]
    )
  }
  if (rows.length === 1) return rows[0]
  if (!rows.length) throw new Error(`No ${noun} matches "${raw}".`)
  throw new Error(`"${raw}" matches several ${table}: ${rows.map(r => `${r.name} (${r.id})`).join(', ')}. Pass the ${noun} id.`)
}

// ── single-column fields ──────────────────────────────────────────────────────

type FieldKind = 'bool' | 'int' | 'date' | 'text'
interface FieldDef {
  label: string
  column: string
  kind: FieldKind
  clearable?: boolean
  min?: number
  options?: string[]
  unit?: string
  max?: number
}

function fieldOp(d: FieldDef): ExtraOp {
  const shown = (v: unknown) => (v == null || v === '' ? '—' : d.kind === 'bool' ? yesNo(v) : d.unit ? unitsOf(Number(v), d.unit) : String(v))
  return {
    label: d.label,
    columns: [`p.${d.column}`],
    parse: input => {
      const raw = input.value
      if (d.kind === 'bool') {
        const b = flag(raw)
        if (b === null) return fail(`${d.label} needs true or false.`)
        return { value: String(b), label: b ? 'Yes' : 'No' }
      }
      const s = text(raw)
      if (!s) {
        if (!d.clearable) return fail(`${d.label} needs a value.`)
        return { value: '', label: 'cleared' }
      }
      if (d.kind === 'int') {
        const n = num(s)
        if (!Number.isInteger(n) || n < (d.min ?? 0)) return fail(`${d.label} needs a whole number of ${d.min ?? 0} or more.`)
        return { value: String(n), label: d.unit ? unitsOf(n, d.unit) : String(n) }
      }
      if (d.kind === 'date') {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s))) return fail(`${d.label} needs a date as YYYY-MM-DD.`)
        return { value: s, label: s }
      }
      if (d.options && !d.options.includes(s)) return fail(`${d.label} must be one of: ${d.options.join(', ')}.`)
      if (d.max && s.length > d.max) return fail(`${d.label} is up to ${d.max} characters.`)
      return { value: s, label: s }
    },
    now: r => shown(r[d.column] instanceof Date ? r[d.column].toISOString().slice(0, 10) : r[d.column]),
    same: (value, r) => {
      const cur = r[d.column] instanceof Date ? r[d.column].toISOString().slice(0, 10) : r[d.column]
      if (value === '') return cur == null || cur === ''
      if (cur == null) return false
      return d.kind === 'bool' ? String(cur) === value : String(cur) === String(value)
    },
  }
}

// ── stock ─────────────────────────────────────────────────────────────────────

const LEVELS_HELP = 'stock_levels: {products, variants, subs}, each keep | computed | In Stock | Low Stock | Out of Stock'

function levelsOf(input: Record<string, unknown>, fallback: 'keep' | 'computed'): StockLevels {
  const raw = input.stock_levels == null || input.stock_levels === '' ? {} : objectOf(input.stock_levels, 'stock_levels')
  const levels = parseStockLevels(raw, fallback)
  if (!levels) return fail(`Each stock level must be one of ${STOCK_CHOICES.join(', ')}. ${LEVELS_HELP}.`)
  return levels
}

const showLevels = (l: StockLevels) => `products ${l.products}, variants ${l.variants}, sub-variants ${l.subs}`

const stockColumns = ['p.inventory_sync', 'p.stock_status', 'COALESCE(p.is_digital, FALSE) AS is_digital', 'p.low_stock_threshold::float8 AS low_stock_threshold']

// ── operations ────────────────────────────────────────────────────────────────

export const EXTRA_OPERATIONS: Record<string, ExtraOp> = {
  set_stock_sync: {
    label: 'Stock Sync',
    columns: stockColumns,
    parse: async input => {
      const enabled = flag(input.value ?? input.enabled)
      if (enabled === null) return fail('Stock Sync needs value true (follow unit counts) or false (set by hand).')
      const levels = levelsOf(input, enabled ? 'computed' : 'keep')
      if (!enabled && (await stockFollowsInventory())) {
        return fail('Site Controls has stock following inventory, so Stock Sync cannot be turned off for products.')
      }
      return { value: { enabled, ...levels }, label: `${enabled ? 'On' : 'Off'} — ${showLevels(levels)}` }
    },
    now: r => `${r.inventory_sync ? 'sync on' : 'sync off'}, ${r.stock_status ?? '—'}`,
    after: (v: any) => `${v.enabled ? 'sync on' : 'sync off'}, ${v.products === 'keep' ? 'status unchanged' : v.products === 'computed' ? 'status from counts' : v.products}`,
    same: (v: any, r) => r.is_digital === true || (r.inventory_sync === v.enabled && v.products === 'keep' && v.variants === 'keep' && v.subs === 'keep'),
  },
  set_stock_status: {
    label: 'Stock Status',
    columns: stockColumns,
    parse: input => {
      const levels = levelsOf(input, 'keep')
      if (Object.values(levels).every(c => c === 'keep')) return fail(`Stock Status needs at least one level to change. ${LEVELS_HELP}.`)
      return { value: levels, label: showLevels(levels) }
    },
    now: r => r.stock_status ?? '—',
    after: (v: any) => (v.products === 'keep' ? 'product status unchanged' : v.products === 'computed' ? 'from unit counts' : v.products),
    same: (v: any, r) => r.is_digital === true || (v.products !== 'keep' && v.products !== 'computed' && r.stock_status === v.products && v.variants === 'keep' && v.subs === 'keep'),
  },
  set_low_stock_threshold: {
    label: 'Low-Stock Threshold',
    columns: stockColumns,
    parse: input => {
      const s = text(input.value)
      if (!s) return { value: '', label: 'none' }
      const n = num(s)
      if (!(Number.isFinite(n) && n >= 0)) return fail('Low-Stock Threshold needs a number of 0 or more, or blank for none.')
      return { value: String(n), label: `${n} units` }
    },
    now: r => (r.low_stock_threshold == null ? 'none' : `${r.low_stock_threshold} units`),
    same: (v, r) => r.is_digital === true || (v === '' ? r.low_stock_threshold == null : r.low_stock_threshold === Number(v)),
  },
  set_category: {
    label: 'Set Category',
    columns: ['p.category_id::text', '(SELECT c.name FROM categories c WHERE c.id = p.category_id) AS category_name'],
    parse: async input => {
      const raw = text(input.value ?? input.category_value)
      if (!raw) return fail('Set Category needs a category name or id.')
      const c = await resolveRef('categories', raw)
      return { value: c.id, label: c.name }
    },
    now: r => r.category_name ?? '—',
    after: (_v, r) => r.category_name ?? '—',
    same: (v, r) => r.category_id === v,
  },
  set_brand: {
    label: 'Set Brand',
    columns: ['p.brand_id::text', '(SELECT b.name FROM brands b WHERE b.id = p.brand_id) AS brand_name'],
    parse: async input => {
      const raw = text(input.value)
      if (!raw) return { value: '', label: 'no brand' }
      const b = await resolveRef('brands', raw)
      return { value: b.id, label: b.name }
    },
    now: r => r.brand_name ?? '—',
    same: (v, r) => (v === '' ? r.brand_id == null : r.brand_id === v),
  },
  set_gst_percentage: {
    label: 'Set GST Rate',
    columns: ['p.gst_percentage::float8 AS gst_pct', 'p.price_ex_gst::float8 AS price_ex', 'p.base_price::float8 AS price'],
    parse: input => {
      const n = num(input.value)
      if (!ALLOWED_GST_RATES.includes(n)) return fail(`GST rate must be one of ${ALLOWED_GST_RATES.join(', ')}.`)
      return { value: String(n), label: `${n}%` }
    },
    now: r => `${r.gst_pct ?? 0}%${r.price > 0 ? ` (${inr(r.price)})` : ''}`,
    after: (v, r) => `${v}%${r.price_ex > 0 ? ` (${inr(round2(r.price_ex * (1 + Number(v) / 100)))})` : ''}`,
    same: (v, r) => r.gst_pct === Number(v),
    variants: true,
  },
  set_package: {
    label: 'Set Package & Weight',
    columns: ['p.weight_grams', 'p.length_cm::float8 AS length_cm', 'p.breadth_cm::float8 AS breadth_cm', 'p.height_cm::float8 AS height_cm', 'p.package_type'],
    parse: input => {
      const o = objectOf(input.package ?? input.value, 'package')
      const out: Record<string, unknown> = {}
      for (const column of ['weight_grams', 'length_cm', 'breadth_cm', 'height_cm', 'package_type']) {
        const s = text(o[column])
        if (!s) continue
        if (column === 'package_type') {
          if (!Object.keys(PACKAGE_TYPE_LABELS).includes(s)) return fail(`package_type must be one of ${Object.keys(PACKAGE_TYPE_LABELS).join(', ')}.`)
          out[column] = s
          continue
        }
        const n = num(s)
        if (!(n > 0) || (column === 'weight_grams' && !Number.isInteger(n))) {
          return fail(`${column} must be above 0${column === 'weight_grams' ? ' (whole grams)' : ''}.`)
        }
        out[column] = n
      }
      if (!Object.keys(out).length) return fail('package needs at least one of weight_grams, length_cm, breadth_cm, height_cm, package_type.')
      return { value: out, label: Object.entries(out).map(([k, v]) => `${k} ${v}`).join(', ') }
    },
    now: r => [r.weight_grams ? `${r.weight_grams} g` : '', [r.length_cm, r.breadth_cm, r.height_cm].every(Boolean) ? `${r.length_cm}×${r.breadth_cm}×${r.height_cm} cm` : '', r.package_type ?? ''].filter(Boolean).join(', ') || '—',
    same: (v: any, r) => Object.entries(v).every(([k, x]) => r[k] != null && Number(r[k]) === Number(x) || r[k] === x),
    variants: true,
  },
  set_declarations: {
    label: 'Set Legal Declarations',
    columns: ['p.manufacturer_name', 'p.packer_name', 'p.importer_name', 'p.consumer_care'],
    parse: input => {
      const o = objectOf(input.declarations ?? input.value, 'declarations')
      const out: Record<string, string> = {}
      for (const c of ['manufacturer_name', 'manufacturer_address', 'packer_name', 'packer_address', 'importer_name', 'importer_address', 'consumer_care']) {
        const s = text(o[c])
        if (s) out[c] = s
      }
      if (!Object.keys(out).length) return fail('declarations needs at least one of manufacturer_name, manufacturer_address, packer_name, packer_address, importer_name, importer_address, consumer_care.')
      return { value: out, label: Object.keys(out).join(', ') }
    },
    now: r => [r.manufacturer_name && `maker ${r.manufacturer_name}`, r.packer_name && `packer ${r.packer_name}`, r.importer_name && `importer ${r.importer_name}`].filter(Boolean).join(', ') || '—',
    same: (v: any, r) => Object.entries(v).every(([k, x]) => r[k] === x),
  },
  set_moq: fieldOp({ label: 'Set Minimum Order Qty', column: 'moq', kind: 'int', clearable: true, min: 1 }),
  set_extra_delivery_days: fieldOp({ label: 'Set Extra Delivery Days', column: 'extra_delivery_days', kind: 'int', unit: 'days' }),
  set_return_window_days: fieldOp({ label: 'Set Return Window', column: 'return_window_days', kind: 'int', clearable: true, unit: 'days' }),
  set_lead_time_days: fieldOp({ label: 'Set Lead Time', column: 'lead_time_days', kind: 'int', clearable: true, unit: 'days' }),
  set_made_by_us: fieldOp({ label: 'Set Made by Us', column: 'made_by_us', kind: 'bool' }),
  set_cod_allowed: fieldOp({ label: 'Set COD Allowed', column: 'is_cod_allowed', kind: 'bool' }),
  set_fragile: fieldOp({ label: 'Set Fragile', column: 'fragile', kind: 'bool' }),
  set_hazardous: fieldOp({ label: 'Set Hazardous', column: 'hazardous', kind: 'bool' }),
  set_flammable: fieldOp({ label: 'Set Flammable', column: 'flammable', kind: 'bool' }),
  set_oversized: fieldOp({ label: 'Set Oversized', column: 'is_oversized', kind: 'bool' }),
  set_launch_date: fieldOp({ label: 'Set Launch Date', column: 'launch_date', kind: 'date', clearable: true }),
  set_discontinue_date: fieldOp({ label: 'Set Discontinue Date', column: 'discontinue_date', kind: 'date', clearable: true }),
  set_warranty_type: fieldOp({ label: 'Set Warranty Type', column: 'warranty_type', kind: 'text', clearable: true, options: ['manufacturer', 'seller'] }),
  set_replacement_policy: fieldOp({ label: 'Set Replacement Policy', column: 'replacement_policy', kind: 'text', clearable: true, max: 1000 }),
}

export const EXTRA_KEYS = Object.keys(EXTRA_OPERATIONS)
export const extraOperation = (op: string): ExtraOp | null => (Object.hasOwn(EXTRA_OPERATIONS, op) ? EXTRA_OPERATIONS[op] : null)

/** A logged value as History shows it (the API logs the parsed value; names for category / brand). */
export function describeLogged(v: unknown): string {
  if (v == null || v === '') return ''
  if (typeof v === 'boolean') return v ? 'yes' : 'no'
  if (typeof v !== 'object') return String(v)
  return Object.entries(v as Record<string, unknown>)
    .filter(([, x]) => x !== 'keep')
    .map(([k, x]) => `${k} ${typeof x === 'string' && x.length > 30 ? `${x.slice(0, 29)}…` : x}`)
    .join(', ')
}

export const EXTRA_VALUE_HELP =
  'Extra operations. set_stock_sync: value true|false plus stock_levels; set_stock_status: stock_levels; set_low_stock_threshold: value number or blank; set_category: value category name or id; set_brand: value brand name or id (blank = none); set_gst_percentage: value one of '+ALLOWED_GST_RATES.join('|')+' (ex-GST prices stay, tax-inclusive product, variant and sub-variant prices follow, hand-entered subscription prices do not); set_package: package {weight_grams, length_cm, breadth_cm, height_cm, package_type} (follows inherit_to_variants); set_declarations: declarations {manufacturer_name, manufacturer_address, packer_name, packer_address, importer_name, importer_address, consumer_care}; set_moq (1 or more), set_extra_delivery_days, set_return_window_days, set_lead_time_days: whole number (all but extra_delivery_days may be blank to clear); set_made_by_us (true: the store makes it itself, so no supplier and no buying price; the whole price is profit), set_cod_allowed / set_fragile / set_hazardous / set_flammable / set_oversized: true|false; set_launch_date / set_discontinue_date: YYYY-MM-DD or blank; set_warranty_type: manufacturer|seller or blank; set_replacement_policy: text or blank. ' +
  LEVELS_HELP +
  '.'

/** The same help for a store outside India: no GST rate or COD operations. */
export const EXTRA_VALUE_HELP_ABROAD = EXTRA_VALUE_HELP.replace(/ set_gst_percentage: [^;]*;/, '').replace('set_cod_allowed / ', '')
