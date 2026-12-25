import { describe, it, expect } from 'vitest'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'

// An order goes to the address it was placed with, and the shopper may edit or delete that address in their account
// afterwards. SQL about an order therefore reads orderAddressSql or orderAddressJoinSql (@jeffi/gst), which take the copy
// kept on the order first, and never joins the address book itself.

const ROOT = join(__dirname, '..', '..', '..', '..', '..')

const LIVE_ROW = [
  // JOIN addresses a ON a.id = o.shipping_address_id
  /JOIN\s+addresses\s+(?:AS\s+)?\w+\s+ON\s[^`;]{0,160}?\b(?:shipping|billing)_address_id\b/i,
  // (SELECT a.city FROM addresses a WHERE a.id = o.shipping_address_id)
  /(?<!DELETE\s)FROM\s+addresses\b[^`;]{0,200}?\b(?:shipping|billing)_address_id\b/i,
]

/** Still joining it, and why. Take a file off when it changes; put none on. */
const KNOWN: Record<string, string> = {
  'storefront-service/src/app/api/(public)/user/data-export/route.ts': 'the copy first, and only a row of the shopper asking',
  'packages/store-core/src/lib/catalog/homepage-extras.ts': 'counts the towns delivered to',
  'document-service/src/admin/invoices/detail.ts': 'to be changed, together with the correction of an invoice',
  'document-service/src/admin/invoices/draft.ts': 'to be changed, together with the correction of an invoice',
  'document-service/src/admin/invoices/order-invoice.ts': 'the copy first, field by field',
}

function walk(dir: string): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = join(dir, entry.name)
    return entry.isDirectory() ? walk(full) : /\.tsx?$/.test(entry.name) ? [full] : []
  })
}

const sources = (parent: string, match: RegExp) =>
  existsSync(parent) ? readdirSync(parent).filter(n => match.test(n)).flatMap(n => walk(join(parent, n, 'src'))) : []

describe('the address an order was placed with', () => {
  it('knows the ways of reading the address book for an order', () => {
    const live = (sql: string) => LIVE_ROW.some(re => re.test(sql))
    expect(live('FROM orders o\n  LEFT JOIN addresses sa ON sa.id = o.shipping_address_id')).toBe(true)
    expect(live('(SELECT a.city FROM addresses a WHERE a.id = o.billing_address_id)')).toBe(true)
    expect(live('SELECT * FROM addresses WHERE id = $1 AND user_id = $2')).toBe(false)
    expect(live('DELETE FROM addresses a WHERE NOT EXISTS (SELECT 1 FROM orders o WHERE o.shipping_address_id = a.id)')).toBe(false)
  })

  it('is never read from the address book by SQL of its own', () => {
    const files = [...sources(ROOT, /-service$/), ...sources(join(ROOT, 'packages'), /./)]
    expect(files.length).toBeGreaterThan(100)
    const hits = files.filter(f => {
      const src = readFileSync(f, 'utf8')
      return src.includes('addresses') && LIVE_ROW.some(re => re.test(src))
    })
    expect(hits.map(f => relative(ROOT, f)).filter(f => !(f in KNOWN))).toEqual([])
    // Some thousand files: slow on a cold disk.
  }, 60_000)
})
