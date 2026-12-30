import { queryMany } from '@/lib/shared/db'
import { amazonSearch } from './amazon-search'
import { insertCandidate } from './candidates'
import { matchUnit, type MatchDeps } from './match'
import { brandPrefixes, type PrefixStatus } from './prefixes'
import { TABLE } from './units'
import { saveAsin, saveGtin } from './writes'
import type { BrandCounts, RunCounts, RunSample, Unit, UnitRef } from './types'

// Runs the matcher over units and, in apply mode, writes what is safe. A dry run writes nothing at all.

const SAMPLE_CAP = 50
const PREFIX_SAMPLES = 3

export interface Tally {
  counts: RunCounts
  samples: RunSample[]
}
export const emptyTally = (): Tally => ({ counts: {}, samples: [] })

export function makeDeps(search: MatchDeps['search'] = amazonSearch): MatchDeps & { load: (brandId: string | null) => Promise<void> } {
  const cache = new Map<string, Map<string, PrefixStatus>>()
  return {
    search,
    claimed: new Map(),
    prefixStatus: (b, p) => cache.get(b)?.get(p) ?? null,
    async holders(ean, except) {
      const rows: any[] = []
      for (const [level, t] of Object.entries(TABLE))
        rows.push(...(await queryMany(`SELECT '${level}' AS level, id AS unit_id, ${level === 'product' ? 'id' : 'product_id'} AS product_id FROM ${t} WHERE gtin = $1`, [ean])))
      return rows.filter(r => r.unit_id !== except.unitId).map(r => ({ level: r.level, unitId: r.unit_id, productId: r.product_id }) as UnitRef)
    },
    async load(brandId) {
      if (brandId && !cache.has(brandId)) cache.set(brandId, await brandPrefixes(brandId))
    },
  }
}

function sample(t: Tally, s: RunSample) {
  const prefix = s.outcome === 'prefix'
  if (prefix) {
    if (t.samples.filter(x => x.outcome === 'prefix' && x.brandId === s.brandId && x.prefix === s.prefix).length >= PREFIX_SAMPLES) return
  } else if (t.samples.filter(x => x.outcome !== 'prefix').length >= SAMPLE_CAP) return
  t.samples.push(s)
}

export async function processUnit(u: Unit, mode: 'dry_run' | 'apply', runId: string | null, d: ReturnType<typeof makeDeps>, t: Tally): Promise<void> {
  const key = u.brandId ?? 'none'
  const c: BrandCounts = (t.counts[key] ??= { brand: u.brand, units: 0, safe: 0, review: 0, notFound: 0, errors: 0, prefixes: {} })
  c.units++
  const base = { sku: u.sku, name: [u.productName, u.label].filter(Boolean).join(' '), brandId: u.brandId, brand: u.brand }
  try {
    await d.load(u.brandId)
    const dec = await matchUnit(u, d)
    if (dec.prefix) {
      c.prefixes[dec.prefix.prefix] = (c.prefixes[dec.prefix.prefix] ?? 0) + 1
      sample(t, { ...base, outcome: 'prefix', prefix: dec.prefix.prefix, ean: dec.prefix.ean, asin: dec.prefix.asin })
    }
    if (dec.outcome === 'safe') {
      c.safe++
      sample(t, { ...base, outcome: 'safe', asin: dec.save.asin ?? u.asin, ean: dec.save.gtin ?? null })
    } else if (dec.outcome === 'review') {
      c.review++
      sample(t, { ...base, outcome: 'review', asin: dec.candidates[0]?.hit.asin, ean: dec.candidates[0]?.hit.ean })
    } else if (dec.outcome === 'notFound') {
      c.notFound++
      sample(t, { ...base, outcome: 'notFound' })
    }
    if (mode !== 'apply') return
    if (dec.save.asin) await saveAsin(u.level, u.unitId, dec.save.asin, dec.save.asinMatch ?? 'part_number')
    if (dec.save.gtin) await saveGtin(u.level, u.unitId, dec.save.gtin, 'amazon', dec.save.confidence ?? 'part_number')
    for (const cand of dec.candidates) await insertCandidate(cand, runId)
  } catch (e: any) {
    c.errors++
    sample(t, { ...base, outcome: 'error', note: String(e?.message ?? e).slice(0, 200) })
    if (e?.name === 'IntegrationNotConnectedError') throw e
  }
}
