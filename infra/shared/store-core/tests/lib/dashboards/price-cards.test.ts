import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { PRICE_KINDS } from '@/lib/catalog/price-versions-shared'
import { CATALOG, GROUPS, catalogMeta } from '@/lib/dashboards/catalog'
import { BUYING_KINDS, SHOP_KINDS } from '@/lib/dashboards/catalog/prices'
import { checkLayout } from '@/lib/dashboards/layout'
import { TEMPLATES } from '@/lib/dashboards/templates'
import { isTimeChart } from '@/lib/dashboards/types'

describe('price changes in the catalog', () => {
  it('has every kind of price on one side only, what the store pays behind the purchasing scope', () => {
    expect([...SHOP_KINDS, ...BUYING_KINDS].sort()).toEqual([...PRICE_KINDS].sort())
    expect(BUYING_KINDS).toEqual(['cost', 'supplier_cost', 'supplier_list', 'supplier_discount'])
    expect(CATALOG.cubes.cost_changes.scope).toBe('inventory:read')
    for (const k of BUYING_KINDS) expect(CATALOG.cubes.price_changes.from).not.toContain(`'${k}'`)
  })

  it('offers each side to those who may see it', () => {
    const of = (scope: string) => {
      const meta = catalogMeta('manager', [scope])
      return { ids: meta.measures.map((m) => m.id), cubes: meta.cubes.map((c) => c.id), kinds: meta.cubes.find((c) => c.id === 'price_changes')?.dims.find((d) => d.id === 'price_kind')?.values }
    }
    const shop = of('products:read')
    expect(shop.ids.filter((m) => m.startsWith('price_changes.'))).toHaveLength(5)
    expect(shop.ids.filter((m) => m.startsWith('cost_changes.'))).toEqual([])
    expect(shop.cubes).not.toContain('cost_changes')
    expect(shop.kinds).toEqual(SHOP_KINDS)
    const buyer = of('inventory:read')
    expect(buyer.cubes).toContain('cost_changes')
    expect(buyer.cubes).not.toContain('price_changes')
  })
})

describe('the starting points for a dashboard', () => {
  it('ask for values and fields the catalog has, and are kept as written', () => {
    const wrong = TEMPLATES.flatMap((t) =>
      t.layout.widgets.flatMap((w) =>
        (w.series ?? []).flatMap(({ measure }) => {
          const m = CATALOG.measures[measure]
          if (!m) return [`${t.key}: ${measure}`]
          return [
            ...(w.dim && !CATALOG.cubes[m.cube].dims[w.dim] ? [`${t.key}: ${measure} by ${w.dim}`] : []),
            ...(isTimeChart(w.type) && !m.time ? [`${t.key}: ${measure} over time`] : []),
          ]
        })
      )
    )
    expect(wrong).toEqual([])
    for (const t of TEMPLATES) expect(checkLayout(t.layout)).toEqual(t.layout)
    expect(TEMPLATES.map((t) => t.key)).toEqual(expect.arrayContaining(['pricing', 'growth']))
  })
})

describe('names of what a card can show', () => {
  const dir = path.resolve(__dirname, '../../../../i18n/messages')
  const at = (o: unknown, key: string) => key.split('.').reduce((v: any, k) => v?.[k], o)

  it('are there in every language', () => {
    const keys = [
      ...GROUPS.map((g) => `groups.${g}`),
      ...Object.keys(CATALOG.measures).map((id) => `m.${id}`),
      ...Object.values(CATALOG.cubes).flatMap((c) => Object.values(c.dims).map((d) => `dims.${d.label}`)),
      ...Object.values(CATALOG.cubes.cost_changes.dims).concat(CATALOG.cubes.price_changes.dims.price_kind).flatMap((d) => (d.values ?? []).map((v) => `values.${d.label}.${v}`)),
      ...TEMPLATES.flatMap((t) => [`templates.${t.key}.name`, `templates.${t.key}.description`]),
    ]
    const missing = fs.readdirSync(dir).flatMap((locale) => {
      const file = path.join(dir, locale, 'admin.analytics.json')
      if (!fs.existsSync(file)) return []
      const texts = JSON.parse(fs.readFileSync(file, 'utf8'))
      return [...new Set(keys)].filter((k) => typeof at(texts, k) !== 'string').map((k) => `${locale}: ${k}`)
    })
    expect(missing).toEqual([])
  })
})
