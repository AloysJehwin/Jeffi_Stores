import { optionsNotInName } from '@jeffi/api-contracts/src/line-name'

/**
 * One way to name a product line across the three grains.
 *
 * Product, variant and sub-variant are peers in the data model, but the display
 * convention grew up ad hoc as `variant_name ? ' / ' + variant_name : ''`, which
 * silently drops the sub-variant. Every surface that names a line — screens,
 * PDFs, labels, emails — should build the string here so the grains cannot
 * diverge again.
 */

export interface GrainNames {
  product_name?: string | null
  variant_name?: string | null
  sub_variant_name?: string | null
}

/** "Wire / Red / 10mm" — omits absent grains and those a saved name ends with, never leaves a dangling separator. */
export function productLabel(names: GrainNames, separator = ' / '): string {
  return [(names.product_name ?? '').trim(), ...optionsNotInName(names)].filter(Boolean).join(separator)
}

/** Just the grain suffix, for callers that already render the product name; '' where that name holds it. */
export function variantLabel(names: GrainNames, separator = ' / '): string {
  return optionsNotInName(names).join(separator)
}

/** True when the line names a grain below the product. */
export function hasVariantGrain(names: GrainNames): boolean {
  return [names.variant_name, names.sub_variant_name].some(part => !!part?.trim())
}

interface WithSku {
  sku?: string | null
}

/** The article number of an order's line: its sub-option's, its option's, the one saved with it, the product's. */
export function lineSku(line: { sub_variant?: WithSku | null; variant?: WithSku | null; product_sku?: string | null; products?: WithSku | null }): string | null {
  return line.sub_variant?.sku || line.variant?.sku || line.product_sku || line.products?.sku || null
}

const SEPARATORS = [' — ', ' / ', ' (']
const nameHolds = (name: string, grain: string) =>
  SEPARATORS.some(before => name.endsWith(before + grain) || [...SEPARATORS, ')'].some(after => name.includes(before + grain + after)))

/** The line without the grains its saved name holds already ("Mug — Blue", saved from the form): a label then names each once. */
export function grainsOnce<T extends GrainNames>(names: T): T {
  const name = (names.product_name ?? '').trim()
  const held = (grain?: string | null) => !!grain?.trim() && nameHolds(name, grain.trim())
  const once = held(names.variant_name) ? { ...names, variant_name: null } : names
  return held(names.sub_variant_name) ? { ...once, sub_variant_name: null } : once
}
