import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { soldAsSql } from '@/lib/queries'

// A list that reads a product's price but not what it is sold by would show a piece's price for a box. So every shop query
// that selects variant_min_price selects sold_as next to it.

const ROOT = join(__dirname, '..', '..', '..', '..', '..', '..')
const DIRS = ['infra/shared/store-core/src', 'storefront-service/src', 'business-service/src', 'admin-service/src', 'controller-service/src']
const EXEMPT = new Set([
  'infra/shared/store-core/src/lib/queries/catalog.ts', // the staff's product list: prices per piece, with the units beside them
  'admin-service/src/app/(admin)/admin/brands/[id]/view/page.tsx',
  'admin-service/src/app/(admin)/admin/categories/[id]/view/page.tsx',
  'storefront-service/src/app/api/(public)/products/slug/[slug]/variants/route.ts', // the quick-add picker: it gets every unit
])

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap(name => {
    const full = join(dir, name)
    return statSync(full).isDirectory() ? walk(full) : /\.tsx?$/.test(name) ? [full] : []
  })
const count = (src: string, column: string) => src.match(new RegExp(`AS ${column}\\b|'${column}', \\$`, 'g'))?.length ?? 0

describe('the price of what is sold', () => {
  it('goes with the lowest price in every shop query', () => {
    const files = DIRS.flatMap(d => walk(join(ROOT, d))).map(f => [relative(ROOT, f), readFileSync(f, 'utf8')] as const)
    const listing = files.filter(([f, src]) => count(src, 'variant_min_price') > 0 && !EXEMPT.has(f))
    expect(listing.length).toBeGreaterThan(10)
    expect(listing.filter(([, src]) => count(src, 'sold_as') !== count(src, 'variant_min_price')).map(([f]) => f)).toEqual([])
  })

  it('goes by the price the store shows', () => {
    expect(soldAsSql(true)).toContain('SELECT x.price AS price')
    expect(soldAsSql(false)).toContain('COALESCE(NULLIF(x.price_ex_gst, 0), x.price) AS price')
  })
})
