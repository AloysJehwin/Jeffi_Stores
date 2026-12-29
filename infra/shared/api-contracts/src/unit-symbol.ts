// How a unit label reads, shared by the web apps, documents, emails and the app (metro watches this package).
// Only a known area or volume code gets a superscript (m2 → m², ft3 → ft³); every other label shows exactly as
// typed, so "Pack of 12" or "M2 bolt" never turn into 1² or M². Never superscript a trailing digit by pattern.

const POWER_UNITS: Record<string, { symbol: string; side: string }> = {
  mm2: { symbol: 'mm²', side: 'mm' },
  cm2: { symbol: 'cm²', side: 'cm' },
  m2: { symbol: 'm²', side: 'm' },
  km2: { symbol: 'km²', side: 'km' },
  in2: { symbol: 'in²', side: 'in' },
  ft2: { symbol: 'ft²', side: 'ft' },
  yd2: { symbol: 'yd²', side: 'yd' },
  mm3: { symbol: 'mm³', side: 'mm' },
  cm3: { symbol: 'cm³', side: 'cm' },
  m3: { symbol: 'm³', side: 'm' },
  in3: { symbol: 'in³', side: 'in' },
  ft3: { symbol: 'ft³', side: 'ft' },
  yd3: { symbol: 'yd³', side: 'yd' },
}
const BY_SYMBOL = new Map(Object.values(POWER_UNITS).map(u => [u.symbol, u]))

// A label with no dimension must be the exact lowercase code; with an area or volume dimension any case is.
function powerUnit(label: string | null | undefined, dimension?: string | null) {
  const raw = label?.trim()
  if (!raw) return null
  if (dimension && dimension !== 'area' && dimension !== 'volume') return null
  return POWER_UNITS[dimension ? raw.toLowerCase() : raw] ?? BY_SYMBOL.get(raw) ?? null
}

/** The label to show: the symbol for an area or volume code, else the label exactly as typed. */
export function unitSymbol(label: string | null | undefined, dimension?: string | null): string {
  return powerUnit(label, dimension)?.symbol ?? label ?? ''
}

/** True when the label is an area or volume code shown as a symbol (not a word to translate). */
export const isUnitSymbol = (label: string | null | undefined, dimension?: string | null): boolean =>
  powerUnit(label, dimension) != null

/** The length unit of an area or volume code (ft2 → ft) for width and height fields; '' for any other label. */
export const unitSide = (label: string | null | undefined, dimension?: string | null): string =>
  powerUnit(label, dimension)?.side ?? ''

const UNIT_SYNONYMS: Record<string, string[]> = {
  pc: ['pc', 'pcs', 'piece', 'pieces', 'no', 'nos', 'unit', 'units', 'each', 'ea', 'qty'],
  box: ['box', 'boxes', 'bx'],
  pack: ['pack', 'packs', 'pkt', 'pkts', 'packet', 'packets'],
  m: ['m', 'mtr', 'mtrs', 'meter', 'meters', 'metre', 'metres'],
  set: ['set', 'sets'],
  pair: ['pair', 'pairs'],
  roll: ['roll', 'rolls'],
  dozen: ['dozen', 'dozens', 'dz'],
  kg: ['kg', 'kgs'],
}
const UNIT_WORD = new Map(Object.entries(UNIT_SYNONYMS).flatMap(([k, ws]) => ws.map(w => [w, k] as const)))

/** Canonical unit word as customers write it: "Boxes" → box, "nos" → pc. */
export function normUnit(w: unknown): string {
  const s = String(w ?? '').trim().toLowerCase().replace(/\.$/, '')
  return UNIT_WORD.get(s) ?? s
}

/** The `ui.units` messages of a language other than English. */
export type UnitWords = { (key: string): string; has(key: string): boolean }

/** A unit as a paper prints it beside a number: as it is kept, or in another language (`words`) the shop's word for it
 *  (Stk., ud., pce; none counts pieces). Area and volume symbols and the store's own words stay as written. */
export function unitIn(unit: string | null | undefined, words?: UnitWords | null): string {
  if (!words) return unit ?? ''
  if (isUnitSymbol(unit)) return unitSymbol(unit)
  const key = normUnit(unit || 'pc')
  // i18n-keys: ui.units.*
  return /^[a-z]+$/.test(key) && words.has(key) ? words(key) : (unit ?? '')
}

/** A line's unit on an invoice or a packing slip: India's codes (NOS, KG) and English ones in capitals; in another
 *  language as unitIn. */
export function paperUnit(unit: string | null | undefined, india: boolean, words?: UnitWords | null): string {
  if (india || !words) return unit ? unit.toUpperCase() : india ? 'NOS' : 'UNIT'
  return unitIn(unit, words)
}
