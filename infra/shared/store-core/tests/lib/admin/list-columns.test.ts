import fs from 'node:fs'
import path from 'node:path'
import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryMany: vi.fn(), queryOne: vi.fn(), withTransaction: vi.fn() }))

import { columnMeta, columnSorts, columnValuesQuery, exportGrants, exportQuery, listColumnsOf, normalizeQuery, type FilterEntity } from '@jeffi/list-filters'
import { ALL_SCOPE_KEYS } from '@/lib/auth/scopes'
import { FILTER_ENTITIES } from '@/lib/filters/registry'
import { COLUMN_TITLES } from '@/lib/filters/entities/columns'
import { CHANNEL_PRODUCT_ENTITIES } from '@/lib/filters/entities/channel-products'
import { entityColumns } from '@/lib/export/entity'
import { entityOrderBy } from '@/lib/queries/shared'
import { isListKey, listColumnsInitial, saveListColumns } from '@/lib/admin/list-columns'
import { query, queryMany } from '@/lib/shared/db'

const root = path.resolve(__dirname, '../../../../../..')
const MESSAGES = path.join(root, 'infra/shared/i18n/messages')
const labelsOf = (locale: string): Record<string, string> => JSON.parse(fs.readFileSync(path.join(MESSAGES, locale, 'admin.kit.json'), 'utf8')).listTools.columns.label
const OWN_LISTS = ['orders', 'products', 'customers', 'coupons', 'brands', 'categories', 'suppliers', 'business_customers', 'business_rfqs', 'enquiries', 'messaging', 'review_forms', 'subscriptions', 'wallet', 'amazon.listings', 'quotations', 'purchase-orders', 'cash_sale', 'packing_slips', 'pickups', 'returns', 'replacements', 'reviews', 'logs.email', 'logs.sms', 'logs.whatsapp', 'audit']
// Every extra column of a list, also those that take a scope of their own.
const all = (e: FilterEntity) => listColumnsOf(e, () => true)
const lists = Object.values(FILTER_ENTITIES).filter(e => all(e).length)

beforeEach(() => {
  vi.mocked(query).mockResolvedValue({ rows: [], rowCount: 1 } as never)
})

describe('the extra columns of the admin lists', () => {
  it('are offered by every list page with own columns; a sales channel’s products offer the product list’s', () => {
    expect(OWN_LISTS.filter(k => !all(FILTER_ENTITIES[k]).length)).toEqual([])
    for (const e of Object.values(CHANNEL_PRODUCT_ENTITIES)) expect(all(e)).toEqual(all(FILTER_ENTITIES.products))
  })

  it('are on every kit table that shows a list of the registry', () => {
    const walk = (dir: string): string[] =>
      fs.readdirSync(dir, { withFileTypes: true }).flatMap(d => (d.isDirectory() ? walk(path.join(dir, d.name)) : d.name.endsWith('.tsx') ? [path.join(dir, d.name)] : []))
    const missing: string[] = []
    const seen = new Set<string>()
    for (const f of [...walk(path.join(root, 'admin-service/src/app')), ...walk(path.join(root, 'infra/shared/store-core/src/components'))]) {
      const src = fs.readFileSync(f, 'utf8')
      // A card list holds the person's columns as its cards' details.
      for (const [, key] of src.matchAll(/use\w*Details\(\{ list: '([^']+)'/g)) seen.add(key)
      if (!src.includes('<DataTable')) continue
      // A literal key of the registry, or one worked out in the file (a sales channel's products).
      for (const [, key, expr] of src.matchAll(/exportKey=(?:"([^"]+)"|\{(\w+)\})/g)) {
        if (key && !FILTER_ENTITIES[key]) continue
        seen.add(key ?? expr)
        if (!src.includes(key ? `ownColumns={{ list: '${key}'` : `ownColumns={{ list: ${expr} `)) missing.push(`${path.relative(root, f)}: ${key ?? expr}`)
      }
      // A table that offers its rows to no export still holds the person's columns.
      for (const [, key] of src.matchAll(/ownColumns=\{\{ list: '([^']+)'/g)) seen.add(key)
    }
    expect(missing).toEqual([])
    expect([...OWN_LISTS, 'entity'].filter(k => !seen.has(k))).toEqual([])
  })

  it('each have a key a choice can hold, once per list, and a title in every language', () => {
    const locales = fs.readdirSync(MESSAGES).filter(l => fs.existsSync(path.join(MESSAGES, l, 'admin.kit.json')))
    expect(locales.length).toBeGreaterThanOrEqual(15)
    const en = labelsOf('en')
    for (const e of lists) {
      const keys = all(e).map(c => c.key)
      expect(new Set(keys).size, e.key).toBe(keys.length)
      for (const c of all(e)) {
        expect(c.key, e.key).toMatch(/^[a-z][a-z0-9_]{0,47}$/)
        const word = c.label ?? c.key
        expect(COLUMN_TITLES[word], `${e.key}.${c.key}`).toBeTruthy()
        for (const l of locales) expect(labelsOf(l)[word], `${l}: ${word}`).toBeTruthy()
      }
    }
    // The export's English titles are the same words as the menu's.
    expect(COLUMN_TITLES).toEqual(en)
  })

  it('name who changed a record only from the activity log, and never sort by it', () => {
    for (const e of lists)
      for (const c of all(e).filter(c => c.format === 'person')) {
        expect(c.sort, `${e.key}.${c.key}`).toBe(false)
        expect(c.sql).toMatch(/FROM admins lca JOIN users lcu/)
      }
    const changed = listColumnsOf(FILTER_ENTITIES.orders).find(c => c.key === 'changed_by')!
    expect(changed.sql).toContain(`lcl.entity_type IN ('orders', 'order')`)
    expect(changed.sql).toContain('lcl.entity_id = (o.id)::text')
    expect(changed.sql).toContain('ORDER BY lcl.created_at DESC LIMIT 1')
  })

  it('sort on the server through the list’s allow-list; the list’s own sorts win', () => {
    const city = listColumnsOf(FILTER_ENTITIES.orders).find(c => c.key === 'city')!
    expect(entityOrderBy(FILTER_ENTITIES.orders, 'city', 'asc').startsWith(`ORDER BY ${city.sql} ASC NULLS LAST`)).toBe(true)
    expect(entityOrderBy(FILTER_ENTITIES.orders, 'total', 'desc')).toBe(entityOrderBy({ ...FILTER_ENTITIES.orders, columns: [] }, 'total', 'desc'))
    expect(entityOrderBy(FILTER_ENTITIES.orders, 'changed_by', 'asc')).not.toContain('admin_audit_log')
    expect(entityOrderBy(FILTER_ENTITIES.orders, 'nope; DROP', 'asc')).not.toContain('DROP')
  })

  it('join the export as columns that are off by default, never twice', () => {
    for (const e of lists.filter(e => e.export)) {
      const cols = entityColumns(e)
      const keys = cols.map(c => c.key)
      expect(new Set(keys).size, e.key).toBe(keys.length)
      for (const x of listColumnsOf(e, exportGrants(e))) {
        const col = cols.find(c => c.key === x.key)!
        if (e.export!.columns.some(c => c.key === x.key)) continue
        expect(col, `${e.key}.${x.key}`).toMatchObject({ optional: true, label: COLUMN_TITLES[x.label ?? x.key] })
      }
    }
    expect(entityColumns(FILTER_ENTITIES.products).find(c => c.key === 'updated_at')).toMatchObject({ type: 'datetime', label: 'Last changed', optional: true })
  })
})

// The stricter right of each added column whose value a reader of the list would not see on the record's page or in the
// row's detail view (both, and a record's history, take the list's own right). Every other column needs only the list's:
// mail cc and bcc show in the mail row to every reader of the log.
const same = (scope: string, ...keys: string[]) => Object.fromEntries(keys.map(k => [k, scope]))
const STRICTER: Record<string, Record<string, string>> = {
  orders: { payment_mode: 'orders:write', gstin: 'invoices:read' },
  packing_slips: same('orders:read', 'updated_at', 'changed_by', 'awb', 'shipment_status', 'shipped'),
  cash_sale: { phone: 'invoices:write' },
  products: { supplier: 'inventory:read', cost: 'products:write', margin: 'products:write' },
  suppliers: { payable: 'financial:read' },
  brands: { country: 'brands:write' },
  business_customers: same('customers:read', 'orders', 'ltv'),
  business_rfqs: { industry: 'business_customers:read' },
  returns: { phone: 'orders:read', ...same('returns:write', 'reviewed_at', 'reviewed_by', 'updated_at') },
  replacements: { phone: 'orders:read', ...same('replacements:write', 'reviewed_at', 'reviewed_by', 'updated_at') },
  reviews: { delivered_at: 'orders:read', updated_at: 'reviews:write' },
  messaging: { scheduled_at: 'mailer:write' },
  pickups: same('warehouses:write', 'warehouse', 'pickup_slot', 'packages', 'cancelled_at'),
  'amazon.listings': same('merchant_sync:write', 'asin', 'parent_sku', 'price', 'issues', 'synced_at'),
  wallet: same('delhivery:write', 'payment_ref', 'note'),
  audit: same('audit:write', 'entity_id', 'user_agent'),
  'logs.sms': same('audit:write', 'delivery', 'provider', 'price'),
  'logs.whatsapp': same('audit:write', 'delivery', 'provider', 'price'),
  'purchase-orders': same('inventory:write', 'created_at', 'updated_at', 'created_by', 'changed_by'),
}

describe('what an added column may show', () => {
  // A sales channel's products share the product list's columns.
  const own = Object.entries(FILTER_ENTITIES).filter(([k]) => !Object.hasOwn(CHANNEL_PRODUCT_ENTITIES, k))
  const scoped = own.flatMap(([k, e]) => all(e).flatMap(c => (c.scope ? [{ at: `${k}.${c.key}`, e, key: c.key, scope: c.scope }] : [])))
  const reader = (e: FilterEntity) => (s: string) => s === e.scope

  it('takes a stricter right exactly where a reader of the list would not see the value elsewhere', () => {
    const got = own.map(([k, e]) => [k, Object.fromEntries(scoped.filter(x => x.e === e).map(x => [x.key, x.scope]))] as const)
    expect(Object.fromEntries(got.filter(([, m]) => Object.keys(m).length))).toEqual(STRICTER)
    for (const { at, e, scope } of scoped) {
      expect(ALL_SCOPE_KEYS, at).toContain(scope)
      expect(scope, at).not.toBe(e.scope)
    }
  })

  it('is not offered or given out without that right, and never sorts', () => {
    for (const { at, e, key, scope } of scoped) {
      const holder = (s: string) => s === e.scope || s === scope
      expect(columnMeta(e, reader(e)).some(m => m.key === key), at).toBe(false)
      expect(columnValuesQuery(e, [key], ['x'], {}, reader(e)), at).toBeNull()
      expect(columnMeta(e, holder).find(m => m.key === key), at).toMatchObject({ sortable: false })
      expect(columnValuesQuery(e, [key], ['x'], {}, holder)?.columns.map(c => c.key), at).toEqual([key])
      expect(Object.hasOwn(columnSorts(e), key), at).toBe(false)
    }
  })

  it('joins an export only where exporting takes that right', () => {
    for (const { at, e, key, scope } of scoped) {
      if (!e.export || e.export.columns.some(c => c.key === key)) continue
      const may = scope === e.exportScope
      expect(entityColumns(e).some(c => c.key === key), at).toBe(may)
      expect(!!exportQuery(e, normalizeQuery(e, new URLSearchParams()), { limit: 1, extra: [key] })?.sql.includes(`AS "${key}"`), at).toBe(may)
    }
    const sms = FILTER_ENTITIES['logs.sms']
    expect(listColumnsOf(sms, exportGrants(sms)).map(c => c.key)).toEqual(expect.arrayContaining(['delivery', 'provider', 'price']))
  })
})

describe('a person’s own columns', () => {
  it('takes list keys of the registry’s shape only', () => {
    expect(isListKey('orders')).toBe(true)
    expect(isListKey('amazon.products')).toBe(true)
    expect(isListKey('Orders')).toBe(false)
    expect(isListKey('x'.repeat(70))).toBe(false)
    expect(isListKey(7)).toBe(false)
  })

  it('stores a cleaned choice, and an empty one resets the list', async () => {
    expect(await saveListColumns('a1', 'orders', ['+city', '+nope', 'status'], FILTER_ENTITIES.orders)).toEqual(['+city', 'status'])
    expect(vi.mocked(query).mock.calls[0][1]).toEqual(['a1', 'orders', ['+city', 'status']])
    vi.mocked(query).mockClear()
    expect(await saveListColumns('a1', 'orders', ['+nope'], FILTER_ENTITIES.orders)).toBeNull()
    expect(vi.mocked(query).mock.calls[0][0]).toContain('DELETE FROM admin_list_columns')
  })

  it('hands the admin layout the choices of lists that still exist, with what each offers', async () => {
    vi.mocked(queryMany).mockResolvedValue([
      { list_key: 'orders', columns: ['+city'] },
      { list_key: 'gone', columns: ['name'] },
    ])
    const got = await listColumnsInitial('a1')
    expect(got.choices).toEqual({ orders: ['+city'] })
    expect(Object.keys(got.meta)).toEqual(['orders'])
    expect(got.meta.orders.find(m => m.key === 'city')).toEqual({ key: 'city', label: 'city', format: 'text', sortable: true })
    // A column with a right of its own only for those who hold it.
    expect(got.meta.orders.some(m => m.key === 'payment_mode')).toBe(false)
    const writer = await listColumnsInitial('a1', s => s === 'orders:write')
    expect(writer.meta.orders.find(m => m.key === 'payment_mode')).toMatchObject({ sortable: false })
  })
})
