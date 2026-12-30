import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { getTranslations } from 'next-intl/server'
import { offeredLocales } from '@jeffi/i18n'
import { attentionText } from '@/lib/overview/attention-text'
import type { AttentionItem } from '@/lib/overview/attention'
import { teamAttention } from '@/lib/overviews/team'
import { taskAttention } from '@/lib/overviews/tasks'
import { returnsAttention } from '@/lib/overviews/returns'
import { delhiveryAttention } from '@/lib/overviews/delhivery'
import { cashSaleAttention } from '@/lib/overviews/cash-sale'
import { auditAttention } from '@/lib/overviews/audit'
import { b2bAttention } from '@/lib/overviews/business-customers'
import { rfqAttention } from '@/lib/overviews/business-rfqs'
import { enrichmentAttention } from '@/lib/overviews/catalog-enrichment'
import { classifyGroups, groupAttention, type GroupRow } from '@/lib/overviews/categories'
import { inflationAttention } from '@/lib/overviews/inflation'
import { invoiceAttention } from '@/lib/overviews/invoices'
import { messagingAttention } from '@/lib/overviews/marketing-messaging'
import { offerAttention, type OfferRow } from '@/lib/overviews/offers'
import { poAttention, type OpenPo } from '@/lib/overviews/purchase-orders'
import { quotationAttention } from '@/lib/overviews/quotations'
import { shelfAttention } from '@/lib/overviews/shelving'
import { subscriptionAttention } from '@/lib/overviews/subscriptions'

const t = async () => (await getTranslations('admin.core')) as any

async function expectEnglish(items: AttentionItem[], count: number) {
  const translate = await t()
  expect(items).toHaveLength(count)
  for (const item of items) {
    expect(item.i18n, item.key).toBeDefined()
    const text = attentionText(translate, item)
    expect(text.title, item.key).toBe(item.title)
    expect(text.sub, item.key).toBe(item.sub)
  }
}

describe('attention rows from the other overview builders', () => {
  it('words the team rows', async () => {
    await expectEnglish(teamAttention({ admins: 9, active: 8, mfa: 4, no_mfa: 4, idle: 2, certs_expiring: 1, low_recovery: 3 }), 4)
  })

  it('words the task rows, with and without urgent ones', async () => {
    await expectEnglish(taskAttention({ open: 12, overdue: 3, overdue_urgent: 1, due_today: 1, unassigned: 4 }), 3)
    await expectEnglish(taskAttention({ open: 2, overdue: 1, overdue_urgent: 0, due_today: 0, unassigned: 0 }), 1)
  })

  it('words the returns and replacements rows', async () => {
    const snap = { pendingApproval: 2, pendingApprovalStale: 0, awaitingPickup: 1, inTransitBack: 0, pendingInspection: 3, inspectedNotClosed: 1 }
    await expectEnglish(returnsAttention(snap, 'refund'), 4)
    await expectEnglish(returnsAttention({ ...snap, withdrawals: 1, withdrawalsOldest: '26 Dec' }, 'refund'), 5)
    await expectEnglish(returnsAttention({ ...snap, withdrawals: 2, withdrawalsOldest: '26 Dec' }, 'refund'), 5)
    await expectEnglish(returnsAttention({ ...snap, pendingApprovalStale: 2 }, 'replacement'), 4)
  })

  it('words the courier rows', async () => {
    const snap = {
      inTransit: 9, ndr: 2, overdue: 1, awaitingPickupRequest: 3, awaitingPickupStale: 2, missedPickups: 1, failedPickups: 1,
      codUnremitted: 4, codUnremittedValue: 1200, codStale: 2, weightDisputes: 1,
    }
    await expectEnglish(delhiveryAttention(snap), 6)
    await expectEnglish(delhiveryAttention({ ...snap, missedPickups: 0 }).filter(i => i.key === 'pickups'), 1)
  })

  it('words the cash-sale rows, with and without a cancel rate', async () => {
    const current = { bills: 40, sales: 9000, taxable: 8000, gst: 1000, cancelled: 3, cancelledValue: 12345, tradingDays: 20, avgBill: 225, perDay: 450, cancelRate: 0.075 }
    await expectEnglish(cashSaleAttention({ current, unlinkedLines: 4, unlinkedAmount: 5600 }), 2)
    await expectEnglish(cashSaleAttention({ current: { ...current, cancelRate: null }, unlinkedLines: 0, unlinkedAmount: 0 }), 1)
  })
})

async function expectRows(items: AttentionItem[], keys: string[]) {
  expect(items.map(i => i.key)).toEqual(keys)
  await expectEnglish(items, keys.length)
}

const NOW = new Date('2026-12-06T10:00:00Z')

describe('attention rows from the remaining overview builders', () => {
  it('words the audit rows', async () => {
    await expectRows(auditAttention({ risky: 3, deletes: 2, failed: 25, failed_admin: 2 }), ['failed_admin', 'failed', 'deletes'])
    await expectRows(auditAttention({ risky: 1, deletes: 0, failed: 1, failed_admin: 0 }), ['risky'])
  })

  it('words the B2B customer rows', async () => {
    const pending = [{ user_id: 'u1', company_name: 'Acme Traders', created_at: '2026-12-02T10:00:00Z' }]
    await expectRows(b2bAttention(pending, { amount: 123456, count: 3 }, 2, NOW), ['pending', 'overdue', 'dormant'])
  })

  it('words the RFQ rows, with and without a company', async () => {
    const rfq = { id: 'r1', rfq_number: 'RFQ-0001', status: 'pending', company_name: 'Acme Traders', waiting_since: '2026-12-03T10:00:00Z' }
    await expectRows(rfqAttention([rfq], 2, 1, NOW), ['awaiting', 'offer_accepted', 'stale_quotes'])
    await expectRows(rfqAttention([{ ...rfq, company_name: null }], 0, 0, NOW), ['awaiting'])
    await expectRows(rfqAttention([{ ...rfq, waiting_since: '2026-12-06T08:00:00Z' }], 0, 0, NOW), ['awaiting'])
  })

  it('words the catalog enrichment rows', async () => {
    const state = { pending: 5, pendingStale: 2, oldestPending: null, notReindexed: 3, active: 100, enriched: 60, fields: {} as any, fieldsFilled: null }
    await expectRows(enrichmentAttention(state, 2), ['stale', 'failed', 'not_enriched', 'reindex'])
    await expectRows(enrichmentAttention({ ...state, pendingStale: 0, pending: 4, notReindexed: 0, enriched: 100 }, 0), ['pending'])
  })

  it.each(['category', 'brand'] as const)('words the %s rows', async dim => {
    const base: GroupRow = {
      id: 'x', name: 'Name', isActive: true, parentId: null, parentName: null, hasChildren: false, noImage: false,
      activeProducts: 2, products: 2, stockValue: 100, stockUnits: 5, sales: 0, prevSales: 0, units: 0, margin: null, lastSale: '2026-12-01T00:00:00Z',
    }
    const rows: GroupRow[] = [
      { ...base, id: 'a', name: 'Tea', isActive: false, activeProducts: 3 },
      { ...base, id: 'b', name: 'Coffee', products: 0, activeProducts: 0 },
      { ...base, id: 'c', name: 'Spices', lastSale: null, stockValue: 500 },
      { ...base, id: 'd', name: 'Snacks', noImage: true },
    ]
    await expectRows(groupAttention(dim, classifyGroups(rows, NOW), rows, 4), ['inactive_with_products', 'unassigned', 'empty', 'unused', 'no_image'])
  })

  it('words the inflation rows', async () => {
    const stale = ['Rice', 'Dal', 'Oil', 'Salt'].map(name => ({ name, products: 3 }))
    await expectRows(inflationAttention('2026-01-01T00:00:00Z', stale, 2, NOW), ['stale_run', 'stale_categories', 'rollbacks'])
    await expectRows(inflationAttention(null, [], 0, NOW), ['never'])
  })

  it('words the invoice rows, with and without old ones', async () => {
    const aging = [
      { key: 'd0_30', count: 5, amount: 1000 },
      { key: 'd31_60', count: 2, amount: 5000 },
      { key: 'd90_plus', count: 1, amount: 7000 },
    ]
    await expectRows(invoiceAttention({ aging, drafts: 2, b2bNoIrn: 3, voided: 1 }), ['overdue', 'drafts', 'irn', 'voided'])
    await expectRows(invoiceAttention({ aging: aging.slice(0, 2), drafts: 0, b2bNoIrn: 0, voided: 0 }), ['overdue'])
  })

  it('words the messaging rows, with and without a top failure', async () => {
    const state = { scheduled: 2, overdue: 1, stuck: 2, drafts: 3, next_scheduled: null }
    const cur = { failure_rate: 0.153, failed: 12 } as any
    const failures = [{ key: '63049', label: 'Marketing cap', count: 4 }, { key: '131026', label: 'Message undeliverable', count: 6 }]
    await expectRows(messagingAttention(cur, state, failures), ['stuck', 'overdue', 'wa_cap', 'failure_rate', 'drafts'])
    await expectRows(messagingAttention({ failure_rate: 0.12, failed: 6 } as any, { ...state, overdue: 0, stuck: 0, drafts: 0 }, []), ['failure_rate'])
  })

  it('words the offer rows', async () => {
    const base: OfferRow = {
      id: '1', title: 'Diwali Sale', slug: 'd', status: 'live', startsAt: null, endsAt: null, noImage: false, hasDraft: false,
      products: 3, sales: 0, prevSales: 0, units: 0, orders: 0,
    }
    const rows: OfferRow[] = [
      { ...base, products: 0, endsAt: '2026-12-08T00:00:00Z', noImage: true, hasDraft: true },
      { ...base, id: '2', title: 'Winter', status: 'scheduled', startsAt: '2026-12-09T00:00:00Z' },
    ]
    await expectRows(offerAttention(rows, NOW), ['live_empty', 'expiring', 'no_image', 'starting', 'drafts'])
    await expectRows(offerAttention([rows[1]], NOW), ['starting', 'none_live'])
    const many = ['A', 'B', 'C', 'D'].map((title, i) => ({ ...base, id: String(i), title, products: 0 }))
    await expectRows(offerAttention(many, NOW), ['live_empty'])
  })

  it('words the purchase order rows, with and without a supplier', async () => {
    const po: OpenPo = {
      id: 'p1', po_number: 'PO-0001', supplier_name: 'Acme Supplies', status: 'sent', expected_date: null, days_late: 9,
      total_amount: 1000, received_share: 0, last_grn: null,
    }
    const partial: OpenPo = { ...po, id: 'p2', po_number: 'PO-0002', supplier_name: null, status: 'partial', expected_date: '2026-12-01', days_late: 2, last_grn: '2026-01-01T00:00:00Z' }
    await expectRows(poAttention([po, partial], 3, { amount: 45000, count: 2 }), ['po_overdue', 'po_stalled', 'po_no_date', 'payables_overdue', 'drafts'])
    await expectRows(poAttention([partial], 0, { amount: 0, count: 0 }), ['po_overdue', 'po_stalled'])
  })

  it('words the quotation rows', async () => {
    await expectRows(quotationAttention({ expiring: 3, expiringValue: 45000, lapsed: 2, lapsedValue: 12000, staleDrafts: 1 }), ['expiring', 'drafts', 'lapsed'])
  })

  it('words the shelving rows', async () => {
    const none = { warehouses: 0, locations: 0, used: 0, products_shelved: 0, unshelved_products: 0, unshelved_units: 0, over_shelved: 0 }
    await expectRows(shelfAttention(none), ['setup'])
    await expectRows(shelfAttention({ warehouses: 2, locations: 10, used: 2, products_shelved: 5, unshelved_products: 4, unshelved_units: 1200, over_shelved: 2 }), ['unshelved', 'over', 'empty'])
  })

  it('words the subscription rows', async () => {
    await expectRows(subscriptionAttention({ halted: 2, retrying: 1, due: 5, dueAmount: 12999, ending: 3, abandoned: 4 }), ['halted', 'retrying', 'due', 'ending', 'abandoned'])
  })
})

describe('attention keys in the overview builders', () => {
  const root = join(__dirname, '../../../../i18n/messages/')
  const src = join(__dirname, '../../../src/lib/overviews/')
  const locales = offeredLocales()
  const en = JSON.parse(readFileSync(`${root}en/admin.core.json`, 'utf8'))
  const groups = new Set(Object.keys(en.attention))
  // A key can be a template over a few names: `${ns}` in returns/replacements, `${K}` in categories/brands.
  const EXPAND: Record<string, string[]> = { ns: ['returns', 'replacements'], K: ['categories', 'brands'] }
  const expand = (key: string): string[] => {
    const m = key.match(/\$\{(\w+)\}/)
    return m ? (EXPAND[m[1]] ?? []).flatMap(v => expand(key.replace(m[0], v))) : [key]
  }
  const used = new Set<string>()
  for (const file of readdirSync(src).filter(f => f.endsWith('.ts'))) {
    for (const m of readFileSync(src + file, 'utf8').matchAll(/['`]([A-Za-z${}]+(?:\.[A-Za-z${}]+)*\.(?:title|sub[A-Za-z]*))['`]/g)) {
      for (const k of expand(m[1])) if (groups.has(k.split('.')[0])) used.add(k)
    }
  }

  it('finds the keys the builders write', () => {
    expect(used.size).toBeGreaterThan(100)
  })

  it.each(locales)('has every key in %s', locale => {
    const catalog = JSON.parse(readFileSync(`${root}${locale}/admin.core.json`, 'utf8'))
    const text = (k: string) => `attention.${k}`.split('.').reduce((o, part) => o?.[part], catalog)
    const missing = [...used].filter(k => typeof text(k) !== 'string')
    expect(missing).toEqual([])
  })
})

describe('money rows of a store that bills in euros', () => {
  const EUR = 'EUR'
  const current = { bills: 40, sales: 9000, taxable: 8000, gst: 1000, cancelled: 3, cancelledValue: 12345, tradingDays: 20, avgBill: 225, perDay: 450, cancelRate: 0.075 }

  it('words the cash-sale rows in euros', async () => {
    const rows = cashSaleAttention({ current, unlinkedLines: 4, unlinkedAmount: 5600, currency: EUR })
    await expectEnglish(rows, 2)
    expect(rows.map(r => r.sub)).toEqual(['€12,345 reversed, 7.5% of bills', '€5,600 not tracked against stock'])
    expect(rows.map(r => r.i18n?.sub)).toEqual(['cashSale.cancelled.subRateAbroad', 'cashSale.unlinked.subAbroad'])
    await expectEnglish(cashSaleAttention({ current: { ...current, cancelRate: null }, unlinkedLines: 0, unlinkedAmount: 0, currency: EUR }), 1)
  })

  it('words the invoice, quotation and subscription rows in euros', async () => {
    const aging = [
      { key: 'd0_30', count: 5, amount: 1000 },
      { key: 'd31_60', count: 2, amount: 5000 },
      { key: 'd90_plus', count: 1, amount: 7000 },
    ]
    const invoices = invoiceAttention({ aging, drafts: 0, b2bNoIrn: 0, voided: 0, currency: EUR })
    await expectRows(invoices, ['overdue'])
    expect(invoices[0].sub).toBe('€12,000 outstanding, 1 over 60 days')
    await expectRows(invoiceAttention({ aging: aging.slice(0, 2), drafts: 0, b2bNoIrn: 0, voided: 0, currency: EUR }), ['overdue'])
    const quotes = quotationAttention({ expiring: 3, expiringValue: 45000, lapsed: 2, lapsedValue: 12000, staleDrafts: 0, currency: EUR })
    await expectRows(quotes, ['expiring', 'lapsed'])
    expect(quotes.map(q => q.sub?.split(' ')[0])).toEqual(['€45,000', '€12,000'])
    const subs = subscriptionAttention({ halted: 0, retrying: 0, due: 5, dueAmount: 12999, ending: 0, abandoned: 0, currency: EUR })
    await expectRows(subs, ['due'])
    expect(subs[0].sub).toBe('€12,999 expected; check stock for physical items')
  })

  it('words the B2B overdue row in euros', async () => {
    const rows = b2bAttention([], { amount: 123456, count: 3 }, 0, NOW, EUR)
    await expectRows(rows, ['overdue'])
    expect(rows[0].title).toBe('€123,456 owed by B2B buyers for over 30 days')
  })

  it('words a rupee store with its sign, which the message writes itself', () => {
    const b2b = b2bAttention([], { amount: 123456, count: 3 }, 0, NOW, 'INR')[0]
    expect(b2b.title).toBe('₹1,23,456 owed by B2B buyers for over 30 days')
    expect(b2b.i18n).toMatchObject({ title: 'b2b.overdue.title', params: { amount: '1,23,456' } })
    const cash = cashSaleAttention({ current, unlinkedLines: 0, unlinkedAmount: 0 })[0]
    expect(cash.sub).toBe('₹12,345 reversed, 7.5% of bills')
    expect(cash.i18n).toMatchObject({ sub: 'cashSale.cancelled.subRate', params: { amount: '12,345' } })
  })
})
