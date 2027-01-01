// Every version of every price of a product (table price_versions), as the admin reads it. Safe for the browser.

/** The prices an item has. The last seven belong to somebody or something: `scope` says whom (supplier id, 'pack:20', service id, channel, interval). */
export const PRICE_KINDS = ['selling', 'mrp', 'discount', 'cost', 'supplier_cost', 'supplier_list', 'supplier_discount', 'unit', 'service', 'subscription', 'channel'] as const
export type PriceKind = (typeof PRICE_KINDS)[number]
/** A percentage, not money. */
export const isPercent = (k: PriceKind) => k === 'discount' || k === 'supplier_discount'
/** What the store pays: a rise is bad news. */
export const isBuying = (k: PriceKind) => k === 'cost' || k === 'supplier_cost' || k === 'supplier_list'
/** Kinds that name a supplier or what they charge: for staff who may see purchasing. */
export const isSupplierKind = (k: PriceKind) => k.startsWith('supplier_')

export interface PriceItem {
  /** 'product', or the variant's or sub-variant's id. */
  key: string
  variantId: string | null
  subVariantId: string | null
  variantName: string | null
  subVariantName: string | null
  active: boolean
  /** Changes recorded, the first version of a price not counted. */
  changes: number
}

export interface PriceVersion {
  /** 1 is the oldest known. */
  n: number
  /** Null: the price was taken away. */
  value: number | null
  exTax: number | null
  /** Against the version before; null for the first and where one of the two is no price. Points for percentages. */
  change: number | null
  at: string
  by: string | null
  /** From records older than the version history. */
  history: boolean
}

export interface PriceLine {
  kind: PriceKind
  scope: string
  scopeName: string | null
  /** Null: the store's currency. */
  currency: string | null
  /** Oldest first; the last one is today's. */
  versions: PriceVersion[]
}

/** What one save changed. */
export interface PriceSave {
  id: string
  at: string
  by: string | null
  changes: { item: string; kind: PriceKind; scope: string; scopeName: string | null; currency: string | null; from: number | null; to: number | null; change: number | null }[]
}

export interface PriceVersions {
  hasVariants: boolean
  items: PriceItem[]
  /** The item the lines belong to. */
  item: string
  lines: PriceLine[]
  /** The product's latest saves, newest first, over all its items. */
  saves: PriceSave[]
}

/** Percent from one price to the next (points between two percentages), to one decimal. */
export function priceChange(kind: PriceKind, from: number | null, to: number | null): number | null {
  if (isPercent(kind)) return from == null && to == null ? null : Math.round(((to ?? 0) - (from ?? 0)) * 10) / 10
  if (from == null || to == null || from === 0) return null
  return Math.round(((to - from) / from) * 1000) / 10
}

export interface VersionRow {
  item: string
  kind: PriceKind
  scope: string
  scope_name: string | null
  currency: string | null
  value: number | null
  ex_tax: number | null
  by: string | null
  source: string | null
  change_id: string | null
  at: string
}

/** Rows oldest first → lines. One save may write a price twice: its last word counts, and a price put back is no version. */
export function linesOf(rows: VersionRow[]): (PriceLine & { item: string; ids: string[] })[] {
  const lines = new Map<string, { head: VersionRow; kept: VersionRow[] }>()
  for (const r of rows) {
    const key = `${r.item}|${r.kind}|${r.scope}`
    const line = lines.get(key) ?? { head: r, kept: [] }
    lines.set(key, line)
    const last = line.kept[line.kept.length - 1]
    if (last && r.change_id && last.change_id === r.change_id) line.kept.pop()
    const before = line.kept[line.kept.length - 1]
    if ((before?.value ?? null) !== r.value) line.kept.push(r)
    line.head = { ...r, scope_name: r.scope_name ?? line.head.scope_name }
  }
  return [...lines.values()]
    .filter(l => l.kept.length)
    .map(({ head, kept }) => ({
      item: head.item,
      kind: head.kind,
      scope: head.scope,
      scopeName: head.scope_name,
      currency: head.currency,
      ids: kept.map(saveId),
      versions: kept.map((r, i) => ({
        n: i + 1,
        value: r.value,
        exTax: r.ex_tax,
        change: i ? priceChange(r.kind, kept[i - 1].value, r.value) : null,
        at: r.at,
        by: r.by,
        history: r.source === 'history',
      })),
    }))
    .sort((a, b) => PRICE_KINDS.indexOf(a.kind) - PRICE_KINDS.indexOf(b.kind) || (a.scopeName ?? '').localeCompare(b.scopeName ?? ''))
}

// Older records carry no save: the same person in the same second is one.
const saveId = (r: VersionRow) => r.change_id ?? `${r.at.slice(0, 19)}|${r.by ?? ''}`

/** The saves behind the lines, newest first; a price's first version is where it starts, not a change. */
export function savesOf(lines: ReturnType<typeof linesOf>, limit = 100): PriceSave[] {
  const saves = new Map<string, PriceSave>()
  for (const l of lines)
    l.versions.forEach((v, i) => {
      if (!i) return
      const id = l.ids[i]
      const save = saves.get(id) ?? { id, at: v.at, by: v.by, changes: [] }
      saves.set(id, save)
      if (v.at > save.at) save.at = v.at
      save.changes.push({ item: l.item, kind: l.kind, scope: l.scope, scopeName: l.scopeName, currency: l.currency, from: l.versions[i - 1].value, to: v.value, change: v.change })
    })
  return [...saves.values()].sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit)
}

/** What a shopper's price is typed from: the MRP, the discount off it and the cost. */
export const TYPED_KINDS = ['selling', 'mrp', 'discount', 'cost'] as const

/** The item's own prices as they stood once the save at `at` was done (its rows are written a moment apart). Null: no such price then. */
export function pricesAt(lines: PriceLine[], at: string): Record<(typeof TYPED_KINDS)[number], PriceVersion | null> {
  const until = new Date(at).getTime() + 1000
  const then = (kind: PriceKind) => {
    const line = lines.find(l => l.kind === kind && !l.scope)
    const v = line?.versions.filter(v => new Date(v.at).getTime() <= until).at(-1)
    return v?.value == null ? null : v
  }
  return { selling: then('selling'), mrp: then('mrp'), discount: then('discount'), cost: then('cost') }
}
