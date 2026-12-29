import fs from 'node:fs'
import path from 'node:path'
import { describe, it, expect } from 'vitest'
import { anchorFromHash, anchorHref, componentEntries, normalizeLabel, placeFromIndex, queryMatches, rowsForCountry, splitHref, type AnchorRow } from '@/lib/admin/search/anchors'
import type { AdminSearchEntry } from '@/lib/admin/search/types'
import ADMIN from '@/lib/admin/search/anchors.json'

describe('component links', () => {
  it('puts the id after the query and reads it back', () => {
    const href = anchorHref('/admin/settings/site-controls?tab=orders', 'orders-max-cart-products')
    expect(href).toBe('/admin/settings/site-controls?tab=orders#c=orders-max-cart-products')
    expect(anchorFromHash(`#${href.split('#')[1]}`)).toBe('orders-max-cart-products')
    expect(splitHref(href).path).toBe('/admin/settings/site-controls')
  })

  it('ignores other hashes and odd ids', () => {
    expect(anchorFromHash('#designs')).toBeNull()
    expect(anchorFromHash('#c=Bad%20Id')).toBeNull()
    expect(anchorFromHash('')).toBeNull()
  })

  it('matches a tab link against the address', () => {
    expect(queryMatches('/p?tab=orders#c=x', new URLSearchParams('tab=orders&x=1'))).toBe(true)
    expect(queryMatches('/p?tab=orders', new URLSearchParams('tab=store'))).toBe(false)
    expect(queryMatches('/p#c=x', new URLSearchParams('tab=store'))).toBe(true)
  })

  it('reads labels the way the page shows them', () => {
    expect(normalizeLabel('  Maximum   products in cart *')).toBe('maximum products in cart')
  })
})

const index: AdminSearchEntry[] = [
  { id: 'page:/admin/settings/site-controls', kind: 'page', label: 'Site controls', href: '/admin/settings/site-controls', group: 'Settings' },
  { id: 'tab:/admin/settings/site-controls:orders', kind: 'tab', label: 'Orders', href: '/admin/settings/site-controls?tab=orders', parent: 'Site controls', group: 'Settings' },
  { id: 'page:/admin/coupons', kind: 'page', label: 'Coupons', href: '/admin/coupons' },
  { id: 'page:/admin/gst', kind: 'page', label: 'GST', href: '/admin/gst', locked: true },
]

describe('placeFromIndex', () => {
  const place = placeFromIndex(index, { '/admin/settings/site-controls': ['store'] }, page => page !== '/admin/coupons/secret')
  const row = (over: Partial<AnchorRow>): AnchorRow => ({ page: '/admin/settings/site-controls', id: 'x', kind: 'field', ...over })

  it('opens a row where its tab entry opens', () => {
    expect(place(row({ tabs: ['orders'] }))).toEqual({ href: '/admin/settings/site-controls?tab=orders', crumbs: ['Site controls', 'Orders'], group: 'Settings' })
  })

  it('opens a default tab on the bare page', () => {
    expect(place(row({ tabs: ['store'] }))?.href).toBe('/admin/settings/site-controls')
  })

  it('hides unknown tabs, locked pages and pages the visitor cannot open', () => {
    expect(place(row({ tabs: ['nope'] }))).toBeNull()
    expect(place(row({ page: '/admin/gst' }))).toBeNull()
    expect(place(row({ page: '/admin/missing' }))).toBeNull()
    expect(place(row({ page: '/admin/coupons/secret' }))).toBeNull()
  })

  it('opens an add form under the page above it', () => {
    expect(place(row({ page: '/admin/coupons/add' }))).toEqual({ href: '/admin/coupons/add', crumbs: ['Coupons'], group: undefined })
  })
})

describe('componentEntries', () => {
  const text = (k: string) => ({ 'a.max': 'Maximum products in cart', 'a.maxHint': 'Blank = no limit', 'a.orders': 'Orders' } as Record<string, string>)[k] ?? null
  const rows: AnchorRow[] = [
    { page: '/admin/settings/site-controls', id: 'orders', kind: 'section', key: 'a.orders', tabs: ['orders'] },
    { page: '/admin/settings/site-controls', id: 'orders-max', kind: 'field', key: 'a.max', tabs: ['orders'], in: 'orders', hint: 'a.maxHint' },
    { page: '/admin/settings/site-controls', id: 'gone', kind: 'field', key: 'a.missing', tabs: ['orders'] },
  ]

  it('builds a component entry with its page › tab › section trail and hint words', () => {
    const [, field, ...rest] = componentEntries(rows, placeFromIndex(index), text, text)
    expect(rest).toEqual([])
    expect(field).toMatchObject({
      id: 'component:/admin/settings/site-controls?tab=orders#c=orders-max',
      kind: 'component',
      label: 'Maximum products in cart',
      parent: 'Site controls › Orders › Orders',
      anchor: 'orders-max',
      section: 'orders',
      keywords: ['Blank = no limit'],
    })
  })
})

describe('rowsForCountry', () => {
  const row = (page: string, id: string, extra: Partial<AnchorRow> = {}): AnchorRow => ({ page, id, kind: 'field', key: `k.${id}`, ...extra })
  const english: Record<string, string> = {
    'k.cod': 'Cash on delivery (COD)', 'k.max': 'Max Discount (₹)', 'k.hours': 'By hour of day (IST)', 'k.pin': 'Pincode',
    'k.site-controls-same-day': 'Same-day and next-day delivery', 'k.cutoff': 'Order cut-off', 'k.store': 'Store name',
    'k.abroad.taxId': 'Tax ID', 'k.amount': 'Amount (₹)', 'k.code': 'Discount code',
  }
  const rows = [
    row('/admin/x', 'cod'), row('/admin/x', 'max'), row('/admin/x', 'hours'), row('/admin/x', 'pin'), row('/admin/x', 'gst', { key: undefined, text: 'GST' }),
    row('/admin/x', 'site-controls-same-day', { kind: 'section' }), row('/admin/x', 'cutoff', { in: 'site-controls-same-day' }),
    row('/admin/x', 'store'), row('/admin/x', 'code'), row('/admin/x', 'taxId', { key: 'k.abroad.taxId' }), row('/admin/wallet', 'amount'),
    row('/admin/x', 'form-ifsc', { store: 'india' }), row('/admin/x', 'form-bic', { store: 'abroad' }), row('/admin/x', 'wh-phone', { key: 'k.warehouseAbroad.phone' }),
  ]
  const ids = (isIndia: boolean) => rowsForCountry(rows, isIndia, k => english[k] ?? null).map(r => r.id)

  it('drops the Indian fields and sections elsewhere, except the wallet’s', () => {
    expect(ids(false)).toEqual(['store', 'code', 'taxId', 'amount', 'form-bic', 'wh-phone'])
  })

  it('drops only the fields of stores elsewhere in India', () => {
    expect(ids(true)).toEqual(rows.map(r => r.id).filter(id => !['taxId', 'form-bic', 'wh-phone'].includes(id)))
  })
})

describe('the committed indexes', () => {
  const root = path.resolve(__dirname, '../../../../../../..')
  const en: Record<string, unknown> = {}
  const dir = path.join(root, 'infra/shared/i18n/messages/en')
  const walk = (o: Record<string, unknown>, p: string) => {
    for (const [k, v] of Object.entries(o)) v && typeof v === 'object' ? walk(v as Record<string, unknown>, `${p}.${k}`) : (en[`${p}.${k}`] = v)
  }
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.json'))) walk(JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')), f.replace(/\.json$/, ''))
  const controller = JSON.parse(fs.readFileSync(path.join(root, 'controller-service/src/lib/search/anchors.json'), 'utf8'))
  const sets: [string, AnchorRow[]][] = [['admin', (ADMIN as { admin: AnchorRow[] }).admin], ['controller', controller.controller], ['ecom', controller.ecom]]

  it.each(sets)('%s: every label key is in the English catalog and every id is unique on its page', (_, rows) => {
    expect(rows.length).toBeGreaterThan(0)
    expect(rows.filter(r => r.key && typeof en[r.key] !== 'string').map(r => r.key)).toEqual([])
    const seen = new Set(rows.map(r => `${r.page}#${r.id}`))
    expect(seen.size).toBe(rows.length)
    expect(rows.every(r => /^[a-z0-9-]{1,120}$/.test(r.id))).toBe(true)
  })
})
