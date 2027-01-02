import { describe, it, expect } from 'vitest'
import fs from 'fs'
import path from 'path'
import { EVERY_PLAN_SCOPE_KEYS, TENANT_SCOPE_KEYS } from '@/lib/auth/scopes'
import { AI_STOREFRONT_SCOPE } from '@/lib/auth/ai-scope'
import { COMPARISON_ROWS, comparisonRowsFor } from '@/lib/tenant-registry/owners'
import { INDIA_REGION } from '@/lib/region/store-region'
import { APP_GROUPS } from '@controller/app/(ecom)/ecom/apps'

// Static audit of what the plans sell (controller-service/database/seeds/seed-plans.sql) against the scope registry,
// the ecom portal's app pages and its pricing comparison.

const seed = fs.readFileSync(path.join(process.cwd(), 'controller-service/database/seeds/seed-plans.sql'), 'utf8')
const PLANS = ['basic', 'growth', 'pro', 'enterprise'] as const
// Not an admin page: the storefront AI the cron fan-out gates on (lib/auth/ai-scope.ts).
const NON_REGISTRY = new Set([AI_STOREFRONT_SCOPE])

function pairs(block: string): Set<string> {
  return new Set([...block.matchAll(/\('(\w+)',\s*'([\w:]+)'\)/g)].map(m => `${m[1]} ${m[2]}`))
}
const insertBlock = seed.slice(seed.indexOf('INSERT INTO public.plan_features'), seed.indexOf('ON CONFLICT (plan_id, scope_key)'))
const pruneBlock = seed.slice(seed.indexOf('DELETE FROM public.plan_features'))
const granted = pairs(insertBlock)
const byPlan = (plan: string) => new Set([...granted].filter(p => p.startsWith(`${plan} `)).map(p => p.split(' ')[1]))

describe('plan scopes (seed-plans.sql)', () => {
  it('grants and keeps the same set: the prune never deletes what the insert adds', () => {
    expect(granted.size).toBeGreaterThan(100)
    expect([...granted].filter(p => !pairs(pruneBlock).has(p))).toEqual([])
    expect([...pairs(pruneBlock)].filter(p => !granted.has(p))).toEqual([])
  })

  it('sells only scopes the registry knows', () => {
    const known = new Set(TENANT_SCOPE_KEYS)
    const unknown = [...new Set([...granted].map(p => p.split(' ')[1]))].filter(k => !known.has(k) && !NON_REGISTRY.has(k))
    expect(unknown).toEqual([])
  })

  it('puts every store admin section in a plan: Enterprise has them all', () => {
    const enterprise = byPlan('enterprise')
    expect(TENANT_SCOPE_KEYS.filter(k => !enterprise.has(k) && !EVERY_PLAN_SCOPE_KEYS.includes(k))).toEqual([])
  })
  it('sells no Owner area: the session grants those on every plan', () => {
    expect([...granted].filter(p => EVERY_PLAN_SCOPE_KEYS.includes(p.split(' ')[1]))).toEqual([])
  })

  it('nests the tiers: each plan keeps everything the one below has', () => {
    for (let i = 1; i < PLANS.length; i++) {
      const upper = byPlan(PLANS[i])
      expect([...byPlan(PLANS[i - 1])].filter(k => !upper.has(k)), `${PLANS[i - 1]} → ${PLANS[i]}`).toEqual([])
    }
  })
})

describe('ecom portal against the plans', () => {
  const sold = new Set([...granted].map(p => p.split(' ')[1]))

  it('tags each app page with a scope some plan sells', () => {
    const apps = APP_GROUPS.flatMap(g => g.apps).filter(a => a.scope)
    expect(apps.filter(a => !sold.has(a.scope!)).map(a => a.slug)).toEqual([])
  })

  it('compares plans only on scopes some plan sells', () => {
    expect(COMPARISON_ROWS.filter(r => r.scopeKey && !sold.has(r.scopeKey)).map(r => r.label)).toEqual([])
  })

  it('compares every row in India, and leaves out abroad what only an Indian store gets', () => {
    expect(comparisonRowsFor(INDIA_REGION)).toBe(COMPARISON_ROWS)
    const abroad = comparisonRowsFor({ country: 'DE' })
    expect(COMPARISON_ROWS.filter(r => !abroad.includes(r)).map(r => r.label)).toEqual([
      'Cash on delivery',
      'Google/Amazon channel sync',
      'Selling on Amazon, Flipkart, Myntra, AJIO, JioMart & eBay',
      'Marketplace field maps & brand approvals',
      'Barcodes & GTIN sync from Amazon',
      'Subscriptions',
      'Delhivery pickup scheduling',
      'Shiprocket as a second carrier',
      'GST compliance & filing',
      'WhatsApp & support inbox',
      'Google Ads reporting',
      'Google Ads campaign management',
      'Meta Ads',
      'Meta Ads campaign management',
      'Marketplace ads',
    ])
  })
})
