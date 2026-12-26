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
