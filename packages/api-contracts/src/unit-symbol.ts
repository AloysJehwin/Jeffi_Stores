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
