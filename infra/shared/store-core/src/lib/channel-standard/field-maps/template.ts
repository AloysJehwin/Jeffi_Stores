import { cellValue, savedTemplateMappings, type TemplateMapping, type UnitRows } from '@/lib/marketplace/catalog-export'
import { loadSellableUnits, type SellableUnit } from '@/lib/marketplace/catalog-load'
import { CHANNEL_LABEL, type MarketplaceChannel } from '@/lib/marketplace/types'
import { isStandardChannel, type StandardIssue } from '../types'
import { resolveRows } from './maps'
import { loadStoredRows } from './store'

// Flipkart, Myntra and AJIO: the right column is the category template's headers; a unit missing a header the
// template marks mandatory is held back from the export.

const LABEL: Record<MarketplaceChannel, string> = CHANNEL_LABEL

/** The store's rows for a template category, per unit (its own category chain decides overrides). */
export async function templateRowsFor(channel: MarketplaceChannel, category: string): Promise<UnitRows | undefined> {
  if (!isStandardChannel(channel)) return undefined
  const stored = await loadStoredRows(channel, category).catch(() => [])
  if (!stored.length) return undefined
  return u => resolveRows(stored, channel, category, u.standard?.categoryIds ?? [])
}

/** Mandatory headers each unit leaves blank (unit key -> headers). */
export function templateGaps(units: SellableUnit[], mapping: Pick<TemplateMapping, 'columns'>, required: string[], rowsFor?: UnitRows): Map<string, string[]> {
  const out = new Map<string, string[]>()
  if (!required.length) return out
  for (const u of units) {
    const rows = rowsFor?.(u) ?? null
    const missing = required.filter(h => {
      const v = cellValue(u, mapping.columns[h], rows?.get(h))
      return v == null || v === ''
    })
    if (missing.length) out.set(u.key, missing)
  }
  return out
}

export const gapMessage = (channel: MarketplaceChannel, missing: string[]) =>
  `Missing for ${LABEL[channel]}: ${missing.join(', ')}. Add ${missing.length > 1 ? 'them' : 'it'} to the product, or map ${missing.length > 1 ? 'them' : 'it'} on the field map (Listings & push, settings).`

/** The product form's check: the template saved for the product's marketplace category, if it marks mandatory columns. */
export async function templateMapIssues(channel: MarketplaceChannel, productId: string, category: string | null): Promise<StandardIssue[]> {
  if (!category || !isStandardChannel(channel)) return []
  try {
    const saved = (await savedTemplateMappings(channel))[category]
    if (!saved?.required?.length) return []
    const [units, rowsFor] = await Promise.all([loadSellableUnits(channel, { productIds: [productId], images: false, standard: true }), templateRowsFor(channel, category)])
    const gaps = templateGaps(units, saved, saved.required, rowsFor)
    return [...gaps].map(([unitKey, missing]) => ({
      channel,
      unitKey,
      field: 'field_map',
      code: 'field_missing',
      severity: 'error' as const,
      message: gapMessage(channel, missing),
      place: 'channels' as const,
    }))
  } catch {
    return []
  }
}
