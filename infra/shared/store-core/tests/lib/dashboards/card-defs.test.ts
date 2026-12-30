import { describe, it, expect } from 'vitest'
import { CATALOG } from '@/lib/dashboards/catalog'
import { CARD_DEFS, cardDef, isNumberDef, numberDef } from '@/lib/dashboards/defs'
import { CATALOG_DEFS } from '@/lib/dashboards/defs/catalog'
import { CUSTOMERS_DEFS } from '@/lib/dashboards/defs/customers'
import { MARKETING_DEFS } from '@/lib/dashboards/defs/marketing'
import { MONEY_DEFS } from '@/lib/dashboards/defs/money'
import { OPS_DEFS } from '@/lib/dashboards/defs/ops'
import { ORDERS_DEFS } from '@/lib/dashboards/defs/orders'
import { pageCubes, pageMeasures } from '@/lib/dashboards/catalog/pages'
import { compileGroup } from '@/lib/dashboards/compile'
import { isAreaKey, isCardLink } from '@/lib/dashboards/layout'

const numbers = Object.entries(CARD_DEFS).flatMap(([area, cards]) => Object.entries(cards).flatMap(([id, d]) => (isNumberDef(d) ? [{ at: `${area}/${id}`, d }] : [])))

describe('what each number of an admin page is', () => {
  it('names every section once, by its key', () => {
    const keys = [ORDERS_DEFS, CATALOG_DEFS, CUSTOMERS_DEFS, MONEY_DEFS, MARKETING_DEFS, OPS_DEFS].flatMap((p) => Object.keys(p))
    expect(keys.filter((k, i) => keys.indexOf(k) !== i)).toEqual([])
    expect(keys.filter((k) => !isAreaKey(k))).toEqual([])
    expect(keys.length).toBeGreaterThan(250)
  })

  it('points at values of the catalog, with filters their cube has and lists of the admin', () => {
    expect(numbers.length).toBeGreaterThan(150)
    const wrong = numbers.flatMap(({ at, d }) => {
      const m = CATALOG.measures[d.m]
      if (!m) return [`${at}: ${d.m}`]
      const dims = CATALOG.cubes[m.cube].dims
      return [
        ...(d.f ?? []).filter((f) => !dims[f.dim] || f.values?.some((v) => dims[f.dim].values && !dims[f.dim].values!.includes(v))).map((f) => `${at}: ${f.dim}`),
        ...(d.list && !isCardLink(d.list) ? [`${at}: ${d.list}`] : []),
      ]
    })
    expect(wrong).toEqual([])
  })

  it('adds the values the pages had counted on their own to the catalog', () => {
    expect(pageMeasures.filter((m) => CATALOG.measures[m.id] !== m).map((m) => m.id)).toEqual([])
    expect(pageCubes.filter((c) => !CATALOG.cubes[c.id]).map((c) => c.id)).toEqual([])
    expect(pageMeasures.filter((m) => !CATALOG.cubes[m.cube]).map((m) => m.id)).toEqual([])
  })

  it('answers for one card, and for none', () => {
    expect(numberDef('google_ads.reports.kpis', 'i0')).toEqual({ m: 'google_ads.spend' })
    expect(cardDef('google_ads.reports.kpis', 'i8')).toEqual({ page: 'derived' })
    expect(numberDef('google_ads.reports.kpis', 'i8')).toBeUndefined()
    expect(cardDef('no.such.kpis', 'i0')).toBeUndefined()
  })

  it('counts Google Ads campaign days once, not again with their ad groups', () => {
    const sql = compileGroup({ cube: CATALOG.cubes.google_ads, measures: [CATALOG.measures['google_ads.spend']], time: 'date', period: { from: '2026-12-01', to: '2026-12-07' }, filters: [] })
    expect(sql.text).toMatch(/WHERE[\s\S]*\(gad\.ad_group_id = 0\)/)
  })
})
