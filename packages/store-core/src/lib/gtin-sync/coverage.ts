import { queryMany } from '@/lib/shared/db'
import { UNITS_SQL } from './units'
import { latestRun } from './runs'
import type { RunRow, RunSample } from './types'

export interface BrandCoverage {
  brandId: string | null
  brand: string | null
  units: number
  withGtin: number
  withAsin: number
  bySource: { amazon: number; brand_sheet: number; scan: number; manual: number; unknown: number }
}
export interface UndecidedPrefix {
  brandId: string
  brand: string | null
  prefix: string
  count: number
  samples: RunSample[]
}

/** Prefixes the latest run met that the store has not decided on yet. */
export function undecidedFrom(run: RunRow | null, decided: Set<string>): UndecidedPrefix[] {
  if (!run) return []
  const out: UndecidedPrefix[] = []
  for (const [brandId, c] of Object.entries(run.counts))
    for (const [prefix, count] of Object.entries(c.prefixes ?? {}))
      if (brandId !== 'none' && !decided.has(`${brandId}:${prefix}`))
        out.push({ brandId, brand: c.brand, prefix, count, samples: run.samples.filter(s => s.outcome === 'prefix' && s.brandId === brandId && s.prefix === prefix) })
  return out.sort((a, b) => b.count - a.count)
}

export async function coverage(): Promise<{ brands: BrandCoverage[]; run: RunRow | null; prefixes: UndecidedPrefix[] }> {
  const rows = await queryMany(
    `SELECT brand_id, brand, count(*)::int AS units,
            count(*) FILTER (WHERE gtin IS NOT NULL)::int AS with_gtin, count(*) FILTER (WHERE asin IS NOT NULL)::int AS with_asin,
            count(*) FILTER (WHERE gtin_source = 'amazon')::int AS s_amazon, count(*) FILTER (WHERE gtin_source = 'brand_sheet')::int AS s_sheet,
            count(*) FILTER (WHERE gtin_source = 'scan')::int AS s_scan, count(*) FILTER (WHERE gtin_source = 'manual')::int AS s_manual,
            count(*) FILTER (WHERE gtin IS NOT NULL AND gtin_source IS NULL)::int AS s_unknown
       FROM (${UNITS_SQL}) x GROUP BY brand_id, brand ORDER BY units DESC`,
    [null, null]
  )
  const brands = rows.map(r => ({
    brandId: r.brand_id ?? null,
    brand: r.brand ?? null,
    units: r.units,
    withGtin: r.with_gtin,
    withAsin: r.with_asin,
    bySource: { amazon: r.s_amazon, brand_sheet: r.s_sheet, scan: r.s_scan, manual: r.s_manual, unknown: r.s_unknown },
  }))
  const run = await latestRun()
  const dec = await queryMany(`SELECT brand_id, prefix FROM brand_gtin_prefixes`)
  return { brands, run, prefixes: undecidedFrom(run, new Set(dec.map(d => `${d.brand_id}:${d.prefix}`))) }
}
