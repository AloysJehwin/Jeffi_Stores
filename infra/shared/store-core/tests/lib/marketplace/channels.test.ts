import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { CHANNEL_ID, channelPagePath, channelScopes, invoiceIssuingChannels, marketplaceSpecs, salesChannels } from '@/lib/marketplace/channels'
import { theirInvoiceSql } from '@/lib/marketplace/ajio-invoice'
import { marketplaceRefusal } from '@/lib/marketplace/order-guard'
import { CHANNEL_LABEL, MARKETPLACE_CHANNELS, ORDER_CHANNELS, ORDER_PREFIX } from '@/lib/marketplace/types'
import { MARKETPLACE_SOURCES } from '@/lib/marketplace/sources'
import { CHANNELS, CHANNEL_INFO, CHANNEL_LOCKS } from '@/lib/channels/types'
import { BRAND_GATED_CHANNELS } from '@/lib/channels/brand-approvals'
import { ADMIN_SCOPES, getScopeForPath } from '@/lib/auth/scopes'
import { INDIA_ONLY_SCOPES } from '@/lib/region/country-policy'
import { CRON_JOBS } from '@/lib/shared/cron-jobs'
import { PAGE_TABS } from '@/lib/admin/search/page-tabs'
import { MARKETPLACE_PROVIDER } from '@/lib/integrations/resolve'
import { MARKETPLACE_FIELDS } from '@/lib/marketplace/registry'
import { STEPS } from '@/lib/setup-guide/registry'
import { RESOLVERS } from '@/lib/setup-guide/status'

// Every place that must know a sales channel knows every channel of the description.
const root = path.resolve(__dirname, '../../../../../..')
const read = (f: string) => fs.readFileSync(path.join(root, f), 'utf8')
const en = JSON.parse(read('infra/shared/i18n/messages/en/admin.marketing.json'))
const plans = read('controller-service/database/seeds/seed-plans.sql')
// document-service does not import store-core: its copies of the list.
const guard = read('document-service/src/lib/marketplace-guard.ts')
const noStockCheck = read('document-service/src/lib/invoice-stock.ts').match(/\[([^\]]*)\]\.includes\(o\.source\)/)?.[1] ?? ''

describe('the sales channel description', () => {
  it('names one rule for an invoice number the marketplace issued, here and in document-service', () => {
    expect(invoiceIssuingChannels()).toEqual(['ajio', 'jiomart'])
    expect(theirInvoiceSql('o')).toContain(`o.source IN ('ajio', 'jiomart')`)
    const theirs = [...(guard.match(/THEIR_INVOICE[^=]*=\s*\{([\s\S]*?)\n\}/)?.[1] ?? '').matchAll(/^\s*(\w+): \{/gm)].map(m => m[1])
    expect(theirs).toEqual(invoiceIssuingChannels())
    // Every order gets an invoice of ours where the marketplace issued none: making one is not refused.
    for (const c of invoiceIssuingChannels()) expect(marketplaceRefusal(c, 'invoice')).toBeNull()
    expect(marketplaceRefusal('flipkart', 'invoice')).toBeTruthy()
  })

  it('has unique ids the database takes, prefixes and providers', () => {
    const all = salesChannels()
    for (const key of ['id', 'orderPrefix', 'provider'] as const) expect(new Set(all.map(c => c[key])).size).toBe(all.length)
    for (const c of all) expect(c.id).toMatch(CHANNEL_ID)
  })

  it('keeps what the first channels were before it', () => {
    // eBay is left out here; it has its own cases below.
    const later = new Set(['ebay'])
    const first = <T,>(xs: readonly T[]) => xs.filter(x => !later.has(String(x)))
    const firstOf = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([k]) => !later.has(k)))
    expect(first(MARKETPLACE_CHANNELS)).toEqual(['myntra', 'ajio', 'flipkart', 'jiomart'])
    expect(first(ORDER_CHANNELS)).toEqual(['amazon', 'flipkart', 'myntra', 'ajio', 'jiomart'])
    expect(firstOf(CHANNEL_LABEL)).toEqual({ amazon: 'Amazon', myntra: 'Myntra', ajio: 'AJIO', flipkart: 'Flipkart', jiomart: 'JioMart (Reliance)' })
    expect(firstOf(ORDER_PREFIX)).toEqual({ amazon: 'AMZ', myntra: 'MYN', ajio: 'AJI', flipkart: 'FKT', jiomart: 'JIO' })
    expect(first(MARKETPLACE_SOURCES)).toEqual(['amazon', 'myntra', 'ajio', 'flipkart', 'jiomart'])
    expect(first(CHANNELS)).toEqual(['gmc', 'amazon', 'amazon_ads', 'meta_ads', 'social', 'razorpay', 'myntra', 'ajio', 'flipkart', 'myntra_ads', 'ajio_ads', 'flipkart_ads', 'jiomart'])
    expect(firstOf(MARKETPLACE_PROVIDER)).toEqual({ myntra: 'myntra_seller', ajio: 'ajio_seller', flipkart: 'flipkart_seller', jiomart: 'jiomart_seller' })
    expect(firstOf(BRAND_GATED_CHANNELS)).toEqual({ amazon: true, myntra: true, ajio: true, flipkart: true, jiomart: true, gmc: false, meta_ads: false })
    expect(Object.keys(CHANNEL_LOCKS).filter(k => !k.startsWith('ebay_'))).toHaveLength(32)
    expect(CHANNEL_LOCKS).toMatchObject({ myntra_sync: 84219661, ajio_stock: 84219673, flipkart_settlements: 84219692 })
    const tabs = ['overview', 'products', 'orders', 'returns', 'listings', 'conversions', 'brands', 'inventory', 'settlements', 'alerts', 'changes', 'runs']
    expect(marketplaceSpecs().filter(c => !later.has(c.id)).map(c => [c.id, c.tabs])).toEqual([
      ['myntra', tabs],
      ['ajio', ['overview', 'products', 'import', ...tabs.slice(2)]],
      ['flipkart', tabs],
      ['jiomart', ['overview', 'products', 'import', ...tabs.slice(2).filter(t => t !== 'conversions')]],
    ])
  })

  it('names no single marketplace on the Finance cards, whose sums hold every one', () => {
    const { periodSub, receivableSub, note } = JSON.parse(read('infra/shared/i18n/messages/en/admin.commerce.json')).financial.marketplace
    for (const c of marketplaceSpecs()) expect(`${periodSub} ${receivableSub} ${note}`).not.toContain(c.name.split(' ')[0])
    expect(`${periodSub} ${receivableSub}`).not.toContain('Amazon')
  })

  for (const c of salesChannels()) {
    const s = channelScopes(c.id)
    it(`${c.name}: scopes, plans, country and the order screens`, () => {
      const keys = ADMIN_SCOPES.map(d => d.key)
      for (const scope of Object.values(s)) {
        expect(keys).toContain(scope)
        for (const plan of c.plans) expect(plans).toContain(`('${plan}', '${scope}')`)
        expect(INDIA_ONLY_SCOPES.includes(scope)).toBe(c.countries === 'IN')
      }
      expect(getScopeForPath(`/admin${channelPagePath(c)}`)).toBe(s.read)
      expect(MARKETPLACE_SOURCES).toContain(c.id)
      expect(guard).toContain(`${c.id}: '${c.name}'`)
      expect(noStockCheck).toContain(`'${c.id}'`)
      const step = STEPS.find(x => x.id === c.id)
      expect([step?.section, step?.scope, RESOLVERS[c.id] && 'resolved']).toEqual(['marketplaces', s.read, 'resolved'])
    })
    if (c.ordersOnly) continue
    it(`${c.name}: console, job, alerts, credentials and texts`, () => {
      expect(CHANNEL_INFO[c.id as never]).toEqual({ label: c.name, path: channelPagePath(c), readScope: s.read })
      for (const job of ['sync', 'settlements', 'stock']) expect(CHANNEL_LOCKS).toHaveProperty(`${c.id}_${job}`)
      expect(CRON_JOBS.find(j => j.id === `${c.id}_sync`)?.tenantScope).toBe(s.read)
      expect(PAGE_TABS[`/admin${channelPagePath(c)}`]).toBeDefined()
      expect(MARKETPLACE_PROVIDER[c.id as never]).toBe(c.provider)
      expect((MARKETPLACE_FIELDS as Record<string, unknown[]>)[c.id]?.length).toBeGreaterThan(0)
      expect(en.marketplace.info[c.id]?.description).toBeTruthy()
    })
  }
})
