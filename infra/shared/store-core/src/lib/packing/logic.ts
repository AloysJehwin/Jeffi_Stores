import { TIME_ZONE } from '@jeffi/i18n'
import { zoneWords } from '@/lib/export/region'
import type { PackageRow, PackBox, PackItem, PackEventRow, PackingSettings, PackPhoto, SealProblem, Tally, TallyLine } from './types'

type TallyEvent = Pick<PackEventRow, 'kind' | 'orderItemId' | 'quantity' | 'undoneAt'>

/** Per-line counts from the events that still stand (an undone event is ignored). */
export function tallyLines(items: { id: string; qty: number }[], events: TallyEvent[]): Tally {
  const lines: TallyLine[] = items.map(it => {
    let packed = 0
    let short = 0
    let damaged = 0
    for (const e of events) {
      if (e.undoneAt || e.orderItemId !== it.id) continue
      const q = Number(e.quantity) || 0
      if (e.kind === 'pack') packed += q
      else if (e.kind === 'unpack') packed -= q
      else if (e.kind === 'short') short += q
      else if (e.kind === 'damaged') damaged += q
    }
    packed = Math.max(0, packed)
    return { itemId: it.id, qty: it.qty, packed, short, damaged, remaining: Math.max(0, it.qty - packed), done: packed >= it.qty }
  })
  const sum = (f: (l: TallyLine) => number) => lines.reduce((a, l) => a + f(l), 0)
  return {
    lines,
    packed: sum(l => Math.min(l.packed, l.qty)),
    total: sum(l => l.qty),
    short: sum(l => l.short),
    damaged: sum(l => l.damaged),
    complete: lines.length > 0 && lines.every(l => l.done),
  }
}

type BoxFit = Pick<PackBox, 'lengthCm' | 'breadthCm' | 'heightCm' | 'tareGrams' | 'maxWeightGrams' | 'isActive' | 'sortOrder'>
type SizedItem = Pick<PackItem, 'lengthCm' | 'breadthCm' | 'heightCm' | 'weightGrams'> & { qty: number }

const vol = (l: number, b: number, h: number) => l * b * h

/** The smallest active box that holds the items' summed volume and weight; null when none does. */
export function suggestBox<B extends BoxFit>(items: SizedItem[], boxes: B[]): B | null {
  let volume = 0
  let weight = 0
  let longest = 0
  for (const it of items) {
    const d = [it.lengthCm, it.breadthCm, it.heightCm]
    if (d.every(x => x != null && x > 0)) {
      volume += vol(it.lengthCm!, it.breadthCm!, it.heightCm!) * it.qty
      longest = Math.max(longest, ...(d as number[]))
    }
    weight += (it.weightGrams ?? 0) * it.qty
  }
  const fits = boxes
    .filter(b => b.isActive)
    .filter(b => vol(b.lengthCm, b.breadthCm, b.heightCm) >= volume)
    .filter(b => Math.max(b.lengthCm, b.breadthCm, b.heightCm) >= longest)
    .filter(b => b.maxWeightGrams == null || b.maxWeightGrams >= weight + b.tareGrams)
  fits.sort((a, b) => vol(a.lengthCm, a.breadthCm, a.heightCm) - vol(b.lengthCm, b.breadthCm, b.heightCm) || a.sortOrder - b.sortOrder)
  return fits[0] ?? null
}

export type BoxRecommendation<B> = { box: B; reason: 'own' | 'fit' }

/**
 * The product's own package when the order is one unit of one package type and an active box has that code;
 * otherwise the smallest box that fits by size.
 */
export function recommendBox<B extends BoxFit & { code: string | null }>(
  items: (SizedItem & { packageType?: string | null })[],
  boxes: B[]
): BoxRecommendation<B> | null {
  const codes = new Set(items.map(i => (i.packageType ?? '').trim().toLowerCase()))
  const units = items.reduce((a, i) => a + i.qty, 0)
  if (items.length > 0 && units === 1 && codes.size === 1) {
    const code = [...codes][0]
    const own = code ? boxes.find(b => b.isActive && b.code && b.code.toLowerCase() === code) : undefined
    if (own) return { box: own, reason: 'own' }
  }
  const fit = suggestBox(items, boxes)
  return fit ? { box: fit, reason: 'fit' } : null
}

/** What the packed units and an empty box should weigh, when the catalogue has the item weights. */
export function expectedWeightGrams(items: PackItem[], tally: Tally, box?: { tareGrams: number } | null): number | null {
  const known = items.filter(i => i.weightGrams)
  if (known.length === 0) return null
  const packed = (id: string) => tally.lines.find(l => l.itemId === id)?.packed ?? 0
  return known.reduce((a, i) => a + (i.weightGrams ?? 0) * packed(i.id), 0) + (box?.tareGrams ?? 0)
}

export interface SealState {
  tally: Tally
  packages: { boxId: string | null; weightGrams: number | null; items: { orderItemId: string; qty: number }[] }[]
  photoCount: number
  /** Expected total weight (see expectedWeightGrams). */
  expectedGrams?: number | null
}

export function sealProblems(state: SealState, s: PackingSettings): SealProblem[] {
  const out: SealProblem[] = []
  const block = (code: SealProblem['code']) => out.push({ code, severity: 'block' })
  if (!state.tally.complete) block('incomplete')
  // One box with nothing assigned means "everything is in it".
  const single = state.packages.length === 1 && state.packages[0].items.length === 0
  if (state.packages.length === 0) {
    if (s.requireBox) block('noBox')
    if (s.requireWeight) block('noWeight')
  } else {
    if (s.requireBox && state.packages.some(p => !p.boxId)) block('noBox')
    if (s.requireWeight && state.packages.some(p => !p.weightGrams)) block('noWeight')
    if (!single) {
      const given = new Map<string, number>()
      for (const p of state.packages) for (const i of p.items) given.set(i.orderItemId, (given.get(i.orderItemId) ?? 0) + i.qty)
      if (state.tally.lines.some(l => (given.get(l.itemId) ?? 0) !== l.packed)) block('unassigned')
    }
  }
  if (s.requireSealedPhoto && state.photoCount === 0) block('noPhoto')
  const total = state.packages.reduce((a, p) => a + (p.weightGrams ?? 0), 0)
  if (state.expectedGrams && total > 0) {
    const off = (Math.abs(total - state.expectedGrams) / state.expectedGrams) * 100
    if (off > s.weightTolerancePct) out.push({ code: 'weightOff', severity: 'warn' })
  }
  return out
}

/** The order on the bench: the server asks before it seals, the bench before it moves the order. */
export function benchSealProblems(b: { tally: Tally; items: PackItem[]; packages: PackageRow[]; photos: PackPhoto[]; boxes: PackBox[]; settings: PackingSettings }): SealProblem[] {
  const box = b.boxes.find(x => x.id === b.packages[0]?.boxId) ?? null
  return sealProblems({ tally: b.tally, packages: b.packages, photoCount: b.photos.length, expectedGrams: expectedWeightGrams(b.items, b.tally, box) }, b.settings)
}

export interface ScanResolve {
  kind?: string
  item?: { product_id?: string | null; variant_id?: string | null } | null
  serial?: { serial_number?: string; product_id?: string; variant_id?: string | null; batch_id?: string | null; order_id?: string | null } | null
  code?: string
}
export type ScanMatch =
  | { type: 'match'; itemId: string; serial?: string; batchId?: string; lot?: string }
  | { type: 'full'; itemId: string }
  | { type: 'wrong' }

/** Which open line a resolved scan packs; a line that is already full is reported, anything else is a wrong item. */
export function matchScan(res: ScanResolve, items: PackItem[], tally: Tally): ScanMatch {
  const productId = res.item?.product_id ?? res.serial?.product_id ?? null
  const variantId = res.item?.variant_id ?? res.serial?.variant_id ?? null
  if (!productId) return { type: 'wrong' }
  const lines = items.filter(i => i.productId === productId && (!variantId || !i.variantId || i.variantId === variantId))
  if (lines.length === 0) return { type: 'wrong' }
  const left = (i: PackItem) => tally.lines.find(l => l.itemId === i.id)?.remaining ?? 0
  const open = lines.find(i => left(i) > 0)
  if (!open) return { type: 'full', itemId: lines[0].id }
  const m: ScanMatch = { type: 'match', itemId: open.id }
  if (res.kind === 'serial' && res.serial?.serial_number) m.serial = res.serial.serial_number
  if (res.kind === 'batch') {
    const it = res.item as any
    if (it?.batch_id) m.batchId = it.batch_id
    if (it?.lot_number) m.lot = it.lot_number
  }
  return m
}

/** A code that is probably an order number, invoice number or AWB rather than a product code. */
export function looksLikeOrderCode(code: string): boolean {
  const c = code.trim()
  return /^\d{9,16}$/.test(c) || /^[A-Za-z]{2,8}[-/]\d[\w/-]*$/.test(c)
}

/** The moment on the store's clock: India's photos say IST, a store abroad names its city. */
export function istStamp(d: Date, timeZone: string = TIME_ZONE): string {
  const f = new Intl.DateTimeFormat('en-GB', { timeZone, day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })
  return `${f.format(d)} ${timeZone === TIME_ZONE ? 'IST' : zoneWords(timeZone)}`
}

/** The two lines burned into the bottom of a proof photo. India calls the parcel number AWB, a store abroad Tracking. */
export function photoStampLines(p: { at: Date; packer: string | null; orderNumber: string; awb?: string | null; weightGrams?: number | null; timeZone?: string; isIndia?: boolean }): string[] {
  const kg = p.weightGrams ? `${(p.weightGrams / 1000).toFixed(p.weightGrams % 1000 === 0 ? 0 : 2)} kg` : null
  return [
    `${istStamp(p.at, p.timeZone)}${p.packer ? `  |  ${p.packer}` : ''}`,
    [`Order ${p.orderNumber}`, p.awb ? `${p.isIndia === false ? 'Tracking' : 'AWB'} ${p.awb}` : null, kg].filter(Boolean).join('  |  '),
  ]
}

export const kgToGrams = (kg: number) => Math.round(kg * 1000)
