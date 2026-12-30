import type { AmazonListing } from '../amazon'
import type { CanonicalFamily, StandardIssue } from '../types'
import { overlayAmazon } from './amazon'
import { unitValues, type ValueContext } from './fields'
import { resolveRows, type ChannelField, type StoredRow } from './maps'

// The field map applied to the listings the converter built: values filled, then each child or standalone
// listing checked against the product type's required fields. A unit that still lacks one is held back.

export interface AmazonMapInput {
  rows: StoredRow[]
  /** The product type's fields; null when the schema couldn't be read (then nothing is mapped or checked). */
  fields: ChannelField[] | null
  business?: ValueContext['business']
  marketplaceId: string
}

export interface AmazonMapResult {
  listings: AmazonListing[]
  issues: StandardIssue[]
  /** Unit keys held back by the map. */
  held: Set<string>
}

const scalarOf = (v: unknown): string | null => (Array.isArray(v) && v[0] && typeof v[0] === 'object' ? String((v[0] as any).value ?? '') || null : null)
const parentOf = (l: AmazonListing): string | null => {
  const rel = l.attributes.child_parent_sku_relationship
  return Array.isArray(rel) && rel[0] ? String((rel[0] as any).parent_sku ?? '') || null : null
}

export function applyAmazonMap(f: CanonicalFamily, listings: AmazonListing[], productType: string, input: AmazonMapInput): AmazonMapResult {
  const issues: StandardIssue[] = []
  const held = new Set<string>()
  if (!input.fields?.length || !listings.length) return { listings, issues, held }
  const rows = resolveRows(input.rows, 'amazon', productType, f.categoryIds)
  const bySku = new Map(f.units.filter(u => u.sku).map(u => [u.sku!, u]))
  const kept: AmazonListing[] = []
  for (const l of listings) {
    const parent = scalarOf(l.attributes.parentage_level) === 'parent'
    const u = parent ? null : bySku.get(l.sku) ?? null
    const values = unitValues(f, u, { business: input.business, title: scalarOf(l.attributes.item_name) })
    const attributes = { ...l.attributes }
    const r = overlayAmazon(attributes, values, rows, input.fields, input.marketplaceId, !parent && l.requirements === 'LISTING')
    const key = u?.key
    if (r.missing.length)
      issues.push({
        channel: 'amazon',
        unitKey: key,
        field: 'field_map',
        code: 'field_missing',
        severity: 'error',
        message: `Missing for Amazon: ${r.missing.map(m => m.label).join(', ')}. Add ${r.missing.length > 1 ? 'them' : 'it'} to the product, or map ${r.missing.length > 1 ? 'them' : 'it'} on the field map (Listings & push, settings).`,
        place: 'channels',
      })
    for (const x of r.invalid)
      issues.push({
        channel: 'amazon',
        unitKey: key,
        field: 'field_map',
        code: 'field_value_invalid',
        severity: 'error',
        message: `Amazon doesn't accept "${x.value}" for ${x.field.label}. Translate it on the field map.`,
        place: 'channels',
      })
    if ((r.missing.length || r.invalid.length) && key) {
      held.add(key)
      continue
    }
    kept.push({ ...l, attributes })
  }
  // A parent whose children were all held back goes too.
  const parents = new Set(kept.map(parentOf).filter(Boolean))
  const out = kept.filter(l => scalarOf(l.attributes.parentage_level) !== 'parent' || parents.has(l.sku))
  return { listings: out, issues, held }
}
