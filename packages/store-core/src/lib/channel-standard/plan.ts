import { labelledValue } from './axes'
import { PROFILES, axisField } from './profiles'
import type { Axis, CanonicalFamily, CanonicalUnit, ChannelPlan, PlannedAxis, PlannedGroup, ResolvedRule, StandardChannel } from './types'

// Family mode -> listing groups. A group is one channel family (Amazon parent, Flipkart style code,
// Myntra/AJIO style); axes the channel can't hold are merged, split into more groups or dropped to
// standalone listings, as the rule says.

/** False when the channel can't express these axes together (Amazon: no variation theme fits). */
export type CanGroup = (axes: PlannedAxis[]) => boolean

const slug = (s: string) => s.normalize('NFKD').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').toUpperCase()

function hash(s: string): string {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return (h >>> 0).toString(36).toUpperCase().padStart(6, '0').slice(-6)
}

/** A style code within the channel's limit: base plus value parts, shortened with a stable hash when long. */
export function styleCode(base: string, parts: string[], max: number): string {
  const full = [slug(base) || 'P', ...parts.map(slug).filter(Boolean)].join('-')
  if (full.length <= max) return full
  const h = hash(full)
  return `${full.slice(0, Math.max(1, max - h.length - 1)).replace(/-+$/, '')}-${h}`
}

const dedupeBrand = (brand: string | null, name: string) => (brand && name.toLowerCase().startsWith(brand.toLowerCase()) ? '' : brand ?? '')

/** A title from the rule's pattern; values are labelled where the kind isn't obvious ("Length 50 mm"). */
export function titleFor(f: CanonicalFamily, pattern: string, values: string[]): string {
  return pattern
    .replace('{brand}', dedupeBrand(f.brand, f.name))
    .replace('{name}', f.name)
    .replace('{product}', f.name)
    .replace('{model}', f.modelNumber ?? '')
    .replace('{values}', values.filter(Boolean).join(' '))
    .replace(/\s+/g, ' ')
    .trim()
}

interface Work {
  axes: { axis: Axis; index: number }[]
  /** Value of each split axis, fixed for this group. */
  fixed: { axis: Axis; index: number; value: string; link: boolean }[]
  units: CanonicalUnit[]
}

function partition(work: Work, split: { axis: Axis; index: number }, link: boolean): Work[] {
  const by = new Map<string, CanonicalUnit[]>()
  for (const u of work.units) {
    const v = u.values[split.index] ?? ''
    by.set(v, [...(by.get(v) ?? []), u])
  }
  return [...by.entries()].map(([value, units]) => ({
    axes: work.axes.filter(a => a.index !== split.index),
    fixed: [...work.fixed, { ...split, value, link }],
    units,
  }))
}

export function planFamily(f: CanonicalFamily, channel: StandardChannel, rule: ResolvedRule, canGroup?: CanGroup): ChannelPlan {
  const profile = PROFILES[channel]
  const notes: string[] = []
  const units = f.units.filter(u => u.active)
  if (rule.mode === 'exclude') return { channel, mode: 'exclude', groups: [], notes: ['Not listed: the Conversions rule says "Don\'t list".'] }

  const planned = (a: Axis): PlannedAxis => ({ kind: a.kind, label: a.label, attr: axisField(channel, a.kind, rule.axisMap) })
  const standalone = (u: CanonicalUnit): PlannedGroup => {
    const values = f.axes.map((a, i) => (u.values[i] ? labelledValue(a, u.values[i]) : '')).filter(Boolean)
    return {
      id: styleCode(u.sku ?? f.sku, [], profile.styleCodeMax),
      linkId: null,
      standalone: true,
      axes: [],
      fixed: [],
      units: [{ unit: u, title: titleFor(f, rule.title, values), values: [] }],
    }
  }
  if (rule.mode === 'standalone' || !f.axes.length || units.length < 2) {
    if (rule.mode === 'standalone' && f.axes.length) notes.push('Every sellable unit is listed on its own.')
    return { channel, mode: rule.mode, groups: units.map(standalone), notes }
  }

  let works: Work[] = [{ axes: f.axes.map((axis, index) => ({ axis, index })), fixed: [], units }]
  // Split by variant: each variant value is its own family.
  if (rule.mode === 'split') works = works.flatMap(w => partition(w, w.axes[0], true))
  // Kinds the channel lists as separate, linked styles (colour on Flipkart, Myntra, AJIO).
  for (const kind of profile.linkKinds) {
    works = works.flatMap(w => {
      const a = w.axes.find(x => x.axis.kind === kind)
      return a ? partition(w, a, true) : [w]
    })
  }

  const groups: PlannedGroup[] = []
  const linkBase = styleCode(f.sku, [], profile.styleCodeMax)
  const linked = works.length > 1 || works.some(w => w.fixed.some(x => x.link))
  const fits = (a: { axis: Axis }) => !profile.groupKinds || profile.groupKinds.includes(a.axis.kind)
  for (const w of works) {
    const unfit = w.axes.filter(a => !fits(a))
    const over = w.axes.filter(fits).slice(profile.maxAxes)
    const overflow = rule.overflow
    const tryGroup = (cur: Work, merged: boolean): PlannedGroup[] | null => {
      let axes: PlannedAxis[] = cur.axes.map(a => planned(a.axis))
      let valueOf = (u: CanonicalUnit) => cur.axes.map(a => u.values[a.index] ?? '')
      if (merged && cur.axes.length > 1) {
        const lead = cur.axes.find(fits) ?? cur.axes[0]
        axes = [{ ...planned(lead.axis), label: cur.axes.map(a => a.axis.label).join(' / ') }]
        valueOf = u => [cur.axes.map(a => (u.values[a.index] ? labelledValue(a.axis, u.values[a.index]) : '')).filter(Boolean).join(' · ')]
      }
      if (!axes.length) return cur.units.map(standalone)
      if (canGroup && !canGroup(axes)) return null
      const fixedValues = cur.fixed.map(x => (x.value ? labelledValue(x.axis, x.value) : '')).filter(Boolean)
      const id = styleCode(f.sku, cur.fixed.map(x => x.value), profile.styleCodeMax)
      return [
        {
          id,
          linkId: linked ? linkBase : null,
          standalone: false,
          axes,
          fixed: cur.fixed.map(x => ({ kind: x.axis.kind, attr: axisField(channel, x.axis.kind, rule.axisMap), value: x.value })),
          units: cur.units.map(u => {
            const values = valueOf(u)
            return { unit: u, values, title: titleFor(f, rule.title, [...fixedValues, ...values.map((v, i) => (merged ? v : labelledValue(cur.axes[i].axis, v)))]) }
          }),
        },
      ]
    }

    if (unfit.length || over.length) {
      const names = [...unfit, ...over].map(a => a.axis.label).join(', ')
      if (overflow === 'split') {
        for (const a of [...unfit, ...over]) notes.push(`${profile.label} takes no "${a.axis.label}" choice in one listing: each value is its own listing.`)
        let parts: Work[] = [w]
        for (const a of [...unfit, ...over]) parts = parts.flatMap(p => partition(p, a, true))
        for (const p of parts) groups.push(...(tryGroup(p, false) ?? p.units.map(standalone)))
        continue
      }
      if (overflow === 'standalone') {
        notes.push(`${profile.label} can't group by ${names}: each unit is listed on its own.`)
        groups.push(...w.units.map(standalone))
        continue
      }
      notes.push(`${profile.label} takes one choice here: ${w.axes.map(a => a.axis.label).join(' and ')} are merged into one.`)
      const merged = tryGroup(w, true)
      if (merged) {
        groups.push(...merged)
        continue
      }
      notes.push(`${profile.label} has no variation for these values: each unit is listed on its own.`)
      groups.push(...w.units.map(standalone))
      continue
    }
    const plain = tryGroup(w, false)
    if (plain) {
      groups.push(...plain)
      continue
    }
    const names = w.axes.map(a => a.axis.label).join(' and ')
    const merged = w.axes.length > 1 ? tryGroup(w, true) : null
    if (merged) {
      notes.push(`${profile.label} has no variation for ${names} together: they are merged into one.`)
      groups.push(...merged)
      continue
    }
    notes.push(`${profile.label} has no variation for ${names}: each unit is listed on its own.`)
    groups.push(...w.units.map(standalone))
  }

  // Myntra: one MRP per style.
  if (profile.splitByMrp) {
    const out: PlannedGroup[] = []
    for (const g of groups) {
      const mrps = [...new Set(g.units.map(u => u.unit.mrp ?? 0))]
      if (g.standalone || mrps.length < 2) {
        out.push(g)
        continue
      }
      notes.push(`${profile.label} needs one MRP per style: ${g.id} is split by MRP.`)
      for (const m of mrps) out.push({ ...g, id: styleCode(g.id, [`MRP${m}`], profile.styleCodeMax), linkId: g.linkId ?? linkBase, units: g.units.filter(u => (u.unit.mrp ?? 0) === m) })
    }
    return { channel, mode: rule.mode, groups: out, notes: [...new Set(notes)] }
  }
  return { channel, mode: rule.mode, groups, notes: [...new Set(notes)] }
}
