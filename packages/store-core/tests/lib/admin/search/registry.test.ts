import { describe, it, expect } from 'vitest'
import { readdirSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { buildAdminSearchIndex, searchableHrefs, NOT_SEARCHABLE } from '@/lib/admin/search/registry'
import { rankEntries } from '@/lib/admin/search/match'
import type { KeyboardShortcuts } from '@/lib/catalog/site-controls'

const root = process.cwd()

const ADMIN = { role: 'administrator', scopes: [] as string[] }
const build = (role: string, scopes: string[], extra: Partial<Parameters<typeof buildAdminSearchIndex>[0]> = {}) =>
  buildAdminSearchIndex({ role, scopes, ...extra })
const ids = (es: { id: string }[]) => es.map(e => e.id)

const noShortcuts = (over: Partial<KeyboardShortcuts> = {}): KeyboardShortcuts => ({
  newProduct: '',
  cashSale: '',
  quotation: '',
  newPo: '',
  orders: '',
  packingSlips: '',
  returns: '',
  gst: '',
  labels: '',
  inventory: '',
  coupons: '',
  campaign: '',
  financial: '',
  customers: '',
  crm: '',
  reviews: '',
  aiAgent: '',
  customShortcuts: '[]',
  ...over,
})

describe('buildAdminSearchIndex: administrator', () => {
  const entries = build(ADMIN.role, ADMIN.scopes)

  it('has pages, tabs and actions', () => {
    const kinds = new Set(entries.map(e => e.kind))
    expect(kinds).toEqual(new Set(['page', 'tab', 'action']))
    expect(ids(entries)).toContain('page:/admin/orders')
    expect(entries.some(e => e.href.startsWith('/admin/ecom'))).toBe(false)
    expect(ids(entries)).not.toContain('page:/admin/settings/ai-pricing')
    expect(ids(entries)).toContain('tab:/admin/financial:pl')
    expect(ids(entries)).toContain('action:new-product')
  })

  it('has unique ids and only /admin hrefs', () => {
    const all = ids(entries)
    expect(new Set(all).size).toBe(all.length)
    for (const e of entries) expect(e.href.startsWith('/admin')).toBe(true)
  })
})

describe('buildAdminSearchIndex: tenant super_admin', () => {
  const scopes = ['orders:read', 'products:write', 'settings:read']
  const entries = build('super_admin', scopes)

  it('sees only what its scopes open', () => {
    const all = ids(entries)
    expect(all).toContain('page:/admin/orders')
    expect(all).toContain('page:/admin/products')
    expect(all).toContain('action:new-product')
    expect(entries.some(e => e.href.startsWith('/admin/ecom'))).toBe(false)
    expect(entries.some(e => e.href.startsWith('/admin/financial'))).toBe(false)
    expect(all).not.toContain('action:new-category')
  })
})

describe('buildAdminSearchIndex: tab scope', () => {
  it('hides a tab with its own scope until it is held', () => {
    const without = build('super_admin', ['settings:write'])
    expect(ids(without)).toContain('page:/admin/settings/site-controls')
    expect(ids(without)).toContain('tab:/admin/settings/site-controls:store')
    expect(ids(without)).not.toContain('tab:/admin/settings/site-controls:notifications')
    const withCrm = build('super_admin', ['settings:write', 'crm:read'])
    expect(ids(withCrm)).toContain('tab:/admin/settings/site-controls:notifications')
  })
})

describe('buildAdminSearchIndex: settings hub', () => {
  const entries = build('super_admin', ['settings:read', 'audit:read'])

  it('lists the hub tabs', () => {
    const all = ids(entries)
    expect(all).toContain('tab:/admin/settings:account')
    expect(all).toContain('tab:/admin/settings:audit')
  })

  it('routes the audit inner tabs into the hub', () => {
    const mail = entries.find(e => e.id === 'tab:/admin/audit:mail_log')
    expect(mail).toBeTruthy()
    expect(mail!.href.startsWith('/admin/settings?')).toBe(true)
    expect(mail!.href).toContain('tab=mail_log')
  })
})

describe('buildAdminSearchIndex: plan-locked pages', () => {
  it('lists a locked page flagged, and only when the plan is what is missing', () => {
    const locked = build('super_admin', ['orders:read'], { lockedScopes: ['crm:read'] })
    expect(locked.find(e => e.id === 'page:/admin/crm')?.locked).toBe(true)
    expect(locked.find(e => e.id === 'page:/admin/orders')?.locked).toBeUndefined()
    expect(locked.some(e => e.kind === 'tab' && e.href.startsWith('/admin/crm'))).toBe(false)
    expect(ids(build('super_admin', ['orders:read']))).not.toContain('page:/admin/crm')
  })
})

describe('buildAdminSearchIndex: region', () => {
  it('leaves India-only pages out for a store elsewhere, locked or not', () => {
    const scopes = ['orders:read', 'delhivery:read', 'delhivery:write']
    expect(ids(build('super_admin', scopes))).toContain('page:/admin/delhivery')
    expect(ids(build('super_admin', scopes, { region: { isIndia: true } }))).toContain('page:/admin/delhivery')
    expect(ids(build('super_admin', scopes, { region: { isIndia: false } }))).not.toContain('page:/admin/delhivery')
    expect(ids(build('super_admin', ['orders:read'], { lockedScopes: ['delhivery:read'], region: { isIndia: false } }))).not.toContain('page:/admin/delhivery')
  })

  it('leaves the finance tabs of Indian payment rails out for a store elsewhere', () => {
    const tabs = (region?: { isIndia: boolean }) => ids(build('super_admin', ['financial:read'], { region })).filter(id => id.startsWith('tab:/admin/financial:'))
    const indian = ['cod_remittance', 'razorpay', 'marketplaces', 'disputes'].map(id => `tab:/admin/financial:${id}`)
    expect(tabs()).toEqual(expect.arrayContaining(indian))
    expect(tabs({ isIndia: true })).toEqual(tabs())
    expect(tabs({ isIndia: false })).toEqual(tabs().filter(id => !indian.includes(id)))
  })

  it('leaves the bank offers and the SMS and WhatsApp templates out for a store elsewhere', () => {
    const tabs = (region?: { isIndia: boolean }) =>
      ids(build('super_admin', ['coupons:read', 'templates:read'], { region })).filter(id => /^tab:\/admin\/(?:offers|marketing\/messaging-templates):/.test(id))
    const indian = ['offers:bank', 'marketing/messaging-templates:sms', 'marketing/messaging-templates:whatsapp'].map(id => `tab:/admin/${id}`)
    expect(tabs()).toEqual(expect.arrayContaining(indian))
    expect(tabs({ isIndia: true })).toEqual(tabs())
    expect(tabs({ isIndia: false })).toEqual(tabs().filter(id => !indian.includes(id)))
  })
})

describe('buildAdminSearchIndex: words of a store abroad', () => {
  const found = (q: string, region?: { isIndia: boolean; country?: string }) =>
    ids(rankEntries(q, build('super_admin', ['returns:read', 'settings:write'], { region })).map(r => r.entry))
  const germany = { isIndia: false, country: 'DE' }

  it('finds the withdrawals under the words customers and staff use, in Europe only', () => {
    for (const q of ['withdraw', 'revoke', '14 days']) {
      expect(found(q, germany), q).toContain('tab:/admin/returns:withdrawals')
      for (const region of [undefined, { isIndia: true, country: 'IN' }, { isIndia: false, country: 'US' }, { isIndia: false }])
        expect(found(q, region), q).not.toContain('tab:/admin/returns:withdrawals')
    }
  })

  it('finds the taxes under the names of the tax', () => {
    for (const q of ['vat', 'gst', 'sales tax', 'mwst', 'tva', 'iva']) expect(found(q, germany)[0], q).toBe('page:/admin/settings/taxes')
  })
})

describe('buildAdminSearchIndex: wallet', () => {
  it('adds the wallet page only with showWallet', () => {
    expect(ids(build('super_admin', ['orders:read'], { showWallet: true }))).toContain('page:/admin/wallet')
    expect(ids(build('super_admin', ['orders:read'], { showWallet: false }))).not.toContain('page:/admin/wallet')
    expect(ids(build('super_admin', ['orders:read']))).not.toContain('page:/admin/wallet')
  })
})

describe('buildAdminSearchIndex: shortcuts', () => {
  it('shows a built-in combo on its action', () => {
    const entries = build(ADMIN.role, ADMIN.scopes, { shortcuts: noShortcuts({ newProduct: 'mod+shift+p' }) })
    expect(entries.find(e => e.id === 'action:new-product')!.shortcut).toBe('mod+shift+p')
    expect(entries.find(e => e.id === 'page:/admin/orders')!.shortcut).toBeUndefined()
  })

  it('shows a custom combo on its page', () => {
    const custom = JSON.stringify([{ id: 'x', label: 'x', path: '/admin/orders', combo: 'mod+o' }])
    const entries = build(ADMIN.role, ADMIN.scopes, { shortcuts: noShortcuts({ customShortcuts: custom }) })
    expect(entries.find(e => e.id === 'page:/admin/orders')!.shortcut).toBe('mod+o')
  })

  it('survives bad custom shortcut JSON', () => {
    const entries = build(ADMIN.role, ADMIN.scopes, { shortcuts: noShortcuts({ customShortcuts: '{nope' }) })
    expect(entries.length).toBeGreaterThan(0)
  })
})

describe('route coverage', () => {
  it('every static admin page is searchable or explicitly not', () => {
    const base = join(root, 'admin-service/src/app/(admin)/admin')
    const found: string[] = []
    const walk = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, e.name)
        if (e.isDirectory()) walk(p)
        else if (e.name === 'page.tsx') found.push(relative(base, dir))
      }
    }
    walk(base)
    const paths = found
      .map(rel => '/admin/' + rel.split(sep).filter(s => s && !/^\(.*\)$/.test(s)).join('/'))
      .map(p => p.replace(/\/$/, ''))
      .filter(p => !p.includes('['))
    const known = new Set([...searchableHrefs(), ...NOT_SEARCHABLE])
    const missing = [...new Set(paths)].filter(p => !known.has(p)).sort()
    expect(
      missing,
      `Admin pages missing from the global search: ${missing.join(', ')}. Add it to the sidebar (lib/admin/nav.ts), EXTRA_PAGES, QUICK_ACTIONS or NOT_SEARCHABLE.`
    ).toEqual([])
  })
})
