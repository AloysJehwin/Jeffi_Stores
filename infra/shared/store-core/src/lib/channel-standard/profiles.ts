import type { AxisKind, ResolvedRule, StandardChannel } from './types'

// What each channel can hold in one listing family, and its hard limits.
// infra/docs/plans/MARKETPLACE_VARIANTS_RESEARCH.md section 6.

export const SIZE_LIKE: AxisKind[] = ['size', 'length', 'diameter', 'width', 'thickness', 'capacity', 'volume', 'weight']

export interface ChannelProfile {
  label: string
  /** Axes inside one listing family (Amazon theme tokens; one selector elsewhere). */
  maxAxes: number
  /** Kinds that make separate listings joined by a shared id (colour styles on Flipkart, Myntra, AJIO). */
  linkKinds: AxisKind[]
  /** Kinds a family axis may have; others don't fit. Unset: any. */
  groupKinds?: AxisKind[]
  /** Every listing of one style shares an MRP (Myntra). */
  splitByMrp?: boolean
  titleMax: number
  descriptionMax: number
  bulletsMax: number
  images: { min: number; max: number; minLongest?: number; minShortest?: number; zoom?: number }
  gtin: 'unless_exempt' | 'optional' | 'ean13'
  wholeRupees: boolean
  styleCodeMax: number
  /** Default rule when the store has set none. */
  defaults: Pick<ResolvedRule, 'mode' | 'overflow' | 'title' | 'images' | 'gtin' | 'placeholderParcel'>
}

const TITLE = '{brand} {name} {values}'

export const PROFILES: Record<StandardChannel, ChannelProfile> = {
  amazon: {
    label: 'Amazon',
    maxAxes: 2,
    linkKinds: [],
    titleMax: 200,
    descriptionMax: 2000,
    bulletsMax: 5,
    images: { min: 1, max: 9, minLongest: 500, zoom: 1000 },
    gtin: 'unless_exempt',
    wholeRupees: false,
    styleCodeMax: 40,
    defaults: { mode: 'family', overflow: 'merge', title: TITLE, images: 'unit_first', gtin: 'exempt_brands', placeholderParcel: 'warn' },
  },
  flipkart: {
    label: 'Flipkart',
    maxAxes: 1,
    linkKinds: ['colour'],
    titleMax: 200,
    descriptionMax: 4000,
    bulletsMax: 5,
    images: { min: 2, max: 5, minLongest: 1000 },
    gtin: 'optional',
    wholeRupees: true,
    styleCodeMax: 40,
    defaults: { mode: 'family', overflow: 'merge', title: TITLE, images: 'unit_first', gtin: 'exempt_brands', placeholderParcel: 'warn' },
  },
  myntra: {
    label: 'Myntra',
    maxAxes: 1,
    linkKinds: ['colour'],
    groupKinds: SIZE_LIKE,
    splitByMrp: true,
    titleMax: 150,
    descriptionMax: 2000,
    bulletsMax: 5,
    images: { min: 5, max: 7, minLongest: 1440, minShortest: 1080 },
    gtin: 'optional',
    wholeRupees: true,
    styleCodeMax: 40,
    defaults: { mode: 'family', overflow: 'split', title: TITLE, images: 'unit_first', gtin: 'exempt_brands', placeholderParcel: 'warn' },
  },
  ajio: {
    label: 'AJIO',
    maxAxes: 1,
    linkKinds: ['colour'],
    groupKinds: SIZE_LIKE,
    titleMax: 150,
    descriptionMax: 2000,
    bulletsMax: 5,
    images: { min: 1, max: 14, minShortest: 1000 },
    gtin: 'ean13',
    wholeRupees: true,
    styleCodeMax: 18,
    defaults: { mode: 'family', overflow: 'split', title: TITLE, images: 'unit_first', gtin: 'exempt_brands', placeholderParcel: 'warn' },
  },
}

/** The channel field an axis kind becomes, before the store's own mapping. */
export const AXIS_FIELDS: Record<StandardChannel, Partial<Record<AxisKind, string>> & { other: string }> = {
  // Amazon theme tokens; amazon.ts turns them into theme names and attributes.
  amazon: {
    size: 'SIZE', length: 'SIZE', diameter: 'SIZE', width: 'SIZE', thickness: 'SIZE', capacity: 'SIZE', volume: 'SIZE', weight: 'SIZE',
    colour: 'COLOR', pack: 'NUMBER_OF_ITEMS', model: 'STYLE', style: 'STYLE', configuration: 'STYLE', material: 'MATERIAL',
    finish: 'STYLE', grade: 'STYLE', thread: 'STYLE', pattern: 'PATTERN', voltage: 'STYLE', power: 'STYLE', other: 'STYLE',
  },
  flipkart: {
    size: 'Size', length: 'Length', diameter: 'Diameter', width: 'Width', thickness: 'Thickness', capacity: 'Capacity', volume: 'Volume',
    weight: 'Weight', colour: 'Color', pack: 'Pack of', model: 'Model Name', style: 'Type', configuration: 'Type', material: 'Material',
    finish: 'Finish', grade: 'Grade', thread: 'Thread Size', pattern: 'Pattern', voltage: 'Voltage', power: 'Power', other: 'Type',
  },
  myntra: { size: 'Brand Size', colour: 'Brand Colour', other: 'Brand Size' },
  ajio: { size: 'Size', colour: 'Primary Color', other: 'Size' },
}

export function axisField(channel: StandardChannel, kind: AxisKind, map: Partial<Record<AxisKind, string>> = {}): string {
  const table = AXIS_FIELDS[channel]
  return map[kind] ?? table[kind] ?? (SIZE_LIKE.includes(kind) ? table.size : undefined) ?? table.other
}
