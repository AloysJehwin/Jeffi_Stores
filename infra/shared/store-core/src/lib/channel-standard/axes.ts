import { AXIS_KINDS, type Axis, type AxisKind } from './types'

// Axis kinds: what a variant level means, whatever the store calls it. Labels in the catalogue are free text
// ("Size", "Cable OD", "Stem / option"), so the kind is read from the label unless the product names one.

export const isAxisKind = (k: unknown): k is AxisKind => typeof k === 'string' && (AXIS_KINDS as readonly string[]).includes(k)

// First match wins, so the narrower words come before "size".
const LABEL_RULES: [RegExp, AxisKind][] = [
  [/colou?r|shade|hue/i, 'colour'],
  [/^size\b/i, 'size'],
  [/pack|pcs|pieces|unit|qty|quantity|count|set of/i, 'pack'],
  [/length|long\b|\blen\b|height/i, 'length'],
  [/diameter|\bdia\b|\bod\b|\bid\b|bore|cable size|cable od|large end|small end|branch size|gauge/i, 'diameter'],
  [/width|wide/i, 'width'],
  [/thick/i, 'thickness'],
  [/capacity|range|torque/i, 'capacity'],
  [/volume|litre|liter|\bml\b/i, 'volume'],
  [/weight|\bkg\b|gram/i, 'weight'],
  [/volt/i, 'voltage'],
  [/watt|power|\bhp\b|\bkw\b/i, 'power'],
  [/thread|pitch|tpi/i, 'thread'],
  [/grade|class|rating/i, 'grade'],
  [/finish|coating|plating/i, 'finish'],
  [/material|trim|alloy|metal/i, 'material'],
  [/pattern|print/i, 'pattern'],
  [/model|part|item code|article/i, 'model'],
  [/style|design/i, 'style'],
  [/size|\bmm\b|inch|dimension/i, 'size'],
  [/type|option|variant|configuration|stem|bonnet|seat|disc|spring|cover|core|component|fitting|end|valve|designation|operation/i, 'configuration'],
]

/** The kind a free-text axis label means; 'other' when nothing fits. */
export function inferAxisKind(label: string | null | undefined): AxisKind {
  const s = String(label ?? '').trim()
  if (!s) return 'size'
  for (const [re, kind] of LABEL_RULES) if (re.test(s)) return kind
  return 'other'
}

/** The family's axes in level order: a stored kind wins over the one read from the label. */
export function familyAxes(input: {
  variantLabel?: string | null
  subVariantLabel?: string | null
  variantAxis?: string | null
  subVariantAxis?: string | null
  hasVariants: boolean
  hasSubVariants: boolean
}): Axis[] {
  const out: Axis[] = []
  const add = (level: 1 | 2, label: string | null | undefined, stored: string | null | undefined) => {
    const kind = isAxisKind(stored) ? stored : inferAxisKind(label)
    out.push({ level, label: String(label ?? '').trim() || defaultLabel(kind), kind, inferred: !isAxisKind(stored) })
  }
  if (input.hasVariants) add(1, input.variantLabel, input.variantAxis)
  if (input.hasVariants && input.hasSubVariants) add(2, input.subVariantLabel, input.subVariantAxis)
  return out
}

const LABELS: Partial<Record<AxisKind, string>> = { colour: 'Colour', pack: 'Pack', configuration: 'Option', other: 'Option' }
const defaultLabel = (kind: AxisKind) => LABELS[kind] ?? kind.charAt(0).toUpperCase() + kind.slice(1)

const UNIT_ALIASES: Record<string, string> = {
  mm: 'mm', cm: 'cm', m: 'm', in: 'in', inch: 'in', inches: 'in', '"': 'in', ft: 'ft', feet: 'ft',
  g: 'g', gm: 'g', gms: 'g', kg: 'kg', ml: 'ml', l: 'l', ltr: 'l', litre: 'l', liter: 'l',
  v: 'V', volt: 'V', volts: 'V', w: 'W', watt: 'W', watts: 'W', kw: 'kW', hp: 'hp', nm: 'Nm', bar: 'bar', psi: 'psi',
  pcs: 'pcs', pc: 'pcs', pieces: 'pcs', nos: 'pcs', set: 'set', pair: 'pair',
}

export interface Measure {
  value: number
  unit: string | null
}

/** The first number in an axis value and the unit after it ("10 mm" -> 10 mm, "1/2 inch" -> 0.5 in, "M10" -> 10). */
export function parseMeasure(raw: string | null | undefined): Measure | null {
  const s = String(raw ?? '').trim()
  if (!s) return null
  const m = s.match(/(\d+(?:\.\d+)?)(?:\s*\/\s*(\d+(?:\.\d+)?))?\s*(mm|cm|m|inches|inch|in|"|ft|feet|gms|gm|g|kg|ml|ltr|litre|liter|l|volts|volt|v|watts|watt|w|kw|hp|nm|bar|psi|pcs|pc|pieces|nos|set|pair)?\b/i)
  if (!m) return null
  const value = m[2] ? Number(m[1]) / Number(m[2]) : Number(m[1])
  if (!Number.isFinite(value)) return null
  const unit = m[3] ? UNIT_ALIASES[m[3].toLowerCase()] ?? m[3] : null
  return { value: Math.round(value * 1000) / 1000, unit }
}

/** A pack size as a count ("Pack of 10" -> 10); null when the value has no whole number. */
export function packCount(raw: string | null | undefined): number | null {
  const m = parseMeasure(raw)
  return m && Number.isInteger(m.value) && m.value > 0 ? m.value : null
}

/** "Length 50 mm" when the kind isn't obvious from the value alone. */
export function labelledValue(axis: Pick<Axis, 'kind' | 'label'>, value: string): string {
  if (['size', 'colour', 'pack', 'model', 'style', 'configuration', 'other'].includes(axis.kind)) return value
  const label = axis.label.trim()
  return label && !new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i').test(value) ? `${label} ${value}` : value
}
