import { ATTRIBUTES } from './attributes'
import { labelledValue } from './axes'
import { PROFILES, SIZE_LIKE } from './profiles'
import type { CanonicalFamily, ChannelPlan, ResolvedRule, StandardChannel } from './types'

// Canonical family -> one row per sellable unit for the sheet channels (Flipkart, Myntra, AJIO) and the
// Flipkart listing API. Rows carry the style a unit belongs to, its size and colour, and every
// attribute under both its registry key and the channel's own field names.

export interface StandardRow {
  unitKey: string
  /** Flipkart Style Code, Myntra style group / VAN, AJIO style code. */
  styleCode: string
  /** Flipkart Group ID, Myntra colour variant group; null when the product is one style. */
  groupId: string | null
  standalone: boolean
  title: string
  size: string | null
  colour: string | null
  price: number | null
  mrp: number | null
  /** Flipkart tax code (GST_18). */
  taxCode: string | null
  /** Registry attributes and the channel's own fields, by key. */
  fields: Record<string, string>
  images: string[]
}

const GST_SLABS = [0, 3, 5, 12, 18, 28, 40]
export const flipkartTaxCode = (rate: number | null) => (rate != null && GST_SLABS.includes(rate) ? `GST_${rate}` : null)

const rupees = (v: number | null, whole: boolean) => (v == null ? null : whole ? Math.round(v) : v)

export function familyToRows(f: CanonicalFamily, channel: StandardChannel, plan: ChannelPlan, rule: ResolvedRule): StandardRow[] {
  const profile = PROFILES[channel]
  const out: StandardRow[] = []
  if (plan.mode === 'exclude') return out
  const base: Record<string, string> = {}
  for (const def of ATTRIBUTES) if (f.attributes[def.key]) base[def.key] = f.attributes[def.key]
  Object.assign(base, rule.fields)
  for (const g of plan.groups) {
    const colourFixed = g.fixed.find(x => x.kind === 'colour')?.value ?? null
    const colourAxis = g.axes.findIndex(a => a.kind === 'colour')
    // The size a sheet wants: the style's size-like axis, else (Flipkart) its one selector.
    const sizeAxis = g.axes.findIndex(a => SIZE_LIKE.includes(a.kind))
    const pickAxis = sizeAxis >= 0 ? sizeAxis : channel === 'flipkart' ? g.axes.findIndex(a => a.kind !== 'colour') : -1
    for (const pu of g.units) {
      const u = pu.unit
      const fields: Record<string, string> = { ...base }
      g.axes.forEach((a, i) => {
        if (pu.values[i]) fields[a.attr] = pu.values[i]
      })
      for (const x of g.fixed) if (x.value) fields[x.attr] = x.value
      // A standalone unit keeps what its values meant, labelled ("Length 50 mm").
      if (g.standalone)
        f.axes.forEach((a, i) => {
          if (u.values[i]) fields[a.label] = labelledValue(a, u.values[i])
        })
      Object.assign(fields, u.attributes)
      const images = (rule.images === 'family' ? f.images : [...u.images, ...f.images]).map(i => i.url)
      out.push({
        unitKey: u.key,
        styleCode: g.id,
        groupId: g.linkId,
        standalone: g.standalone,
        title: pu.title.slice(0, profile.titleMax),
        size: pickAxis >= 0 ? pu.values[pickAxis] || null : null,
        colour: colourFixed ?? (colourAxis >= 0 ? pu.values[colourAxis] || null : null) ?? f.attributes.colour ?? null,
        price: rupees(u.price, profile.wholeRupees),
        mrp: rupees(u.mrp, profile.wholeRupees),
        taxCode: channel === 'flipkart' ? flipkartTaxCode(f.gstRate) : null,
        fields,
        images: [...new Set(images)].slice(0, profile.images.max),
      })
    }
  }
  return out
}
