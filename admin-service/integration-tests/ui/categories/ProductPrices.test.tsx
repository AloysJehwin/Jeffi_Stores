import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { INDIA_REGION, defaultsForCountry } from '@/lib/region/store-region'
import { asAdmin } from '../_support'

const ID = '0f6c1f9e-6a51-4a0c-8b1e-7a4d2f5b9c10'
let region: any = INDIA_REGION
const PRODUCTS = [
  { id: 'p1', name: 'House blend', sku: 'C-1', is_active: true, base_price: '0.00', has_variants: true, variant_min_price: '10.90' },
  { id: 'p2', name: 'Filter papers', sku: 'F-1', is_active: true, base_price: '3.50', has_variants: false, variant_min_price: null },
]
// A row holds only the columns its statement names.
const named = (sql: string) => PRODUCTS.map(p => Object.fromEntries(Object.entries(p).filter(([column]) => sql.includes(column))))
const RECORD = { id: ID, name: 'Coffee', slug: 'coffee', display_order: 1, is_active: true, created_at: '2026-12-26T04:30:00Z', return_allowed: true, return_window_days: 7 }

vi.mock('next/navigation', () => ({
  notFound: () => { throw new Error('NEXT_NOT_FOUND') },
  usePathname: () => '/admin',
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), back: vi.fn() }),
}))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/lib/shared/db', () => ({
  queryOne: async (sql: string) => (/COUNT/.test(sql) ? { total: '2', active: '2' } : RECORD),
  queryMany: async (sql: string) => (/FROM products/.test(sql) ? named(sql) : []),
}))
vi.mock('@/lib/tenancy/get-host', () => ({ getHost: async () => 'admin.shop.test' }))
vi.mock('@/lib/auth/admin-auth', () => ({ getAdminSession: async () => null }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: async () => region }))
vi.mock('@/lib/i18n/store-formatters', async orig => {
  const { regionFormatters } = await orig<typeof import('@/lib/i18n/store-formatters')>()
  return { getAppRegion: async () => region, getStoreFormatters: async () => regionFormatters('en', region) }
})
vi.mock('@/lib/i18n/content/staff', () => ({ localizeForStaff: async (rows: unknown[]) => rows, STAFF_PRODUCT_ROW: [] }))
vi.mock('@/lib/admin/draft-branches', () => ({ draftsForView: async () => [] }))
vi.mock('@/lib/catalog/category-draft', () => ({ categoryDrafts: {} }))
vi.mock('@/lib/catalog/brand-draft', () => ({ brandDrafts: {} }))
vi.mock('@admin/app/(admin)/admin/categories/[id]/view/actions', () => ({ startCategoryDraft: vi.fn() }))
vi.mock('@admin/app/(admin)/admin/brands/[id]/view/actions', () => ({ startBrandDraft: vi.fn() }))
vi.mock('@/components/admin/drafts/EntityDrafts', () => ({ default: () => null }))
vi.mock('@/components/admin/change-log', () => ({ ChangeLog: () => null }))
vi.mock('@/components/admin/share/ShareMenu', () => ({ default: () => null }))
vi.mock('@/components/admin/product-preview/ProductPreview', () => ({ ProductLink: ({ children }: any) => <span>{children}</span> }))
vi.mock('@/components/admin/widgets/WidgetArea', () => ({ WidgetArea: ({ children }: any) => <div>{children}</div> }))

import CategoryViewPage from '@admin/app/(admin)/admin/categories/[id]/view/page'
import BrandViewPage from '@admin/app/(admin)/admin/brands/[id]/view/page'

const show = async (Page: typeof CategoryViewPage) =>
  render(asAdmin(await Page({ params: Promise.resolve({ id: ID }), searchParams: Promise.resolve({}) })))

// The brand page draws its products twice: a list for phones and a table.
describe.each([
  ['category', CategoryViewPage, 1],
  ['brand', BrandViewPage, 2],
] as const)("the products on a %s's page", (_name, Page, times) => {
  beforeEach(() => {
    region = INDIA_REGION
  })

  it('names the lowest price of a product with options, as the products list does', async () => {
    region = defaultsForCountry('DE')
    await show(Page)
    expect(screen.getAllByText('From €10.90').length).toBe(times)
    expect(screen.getAllByText('€3.50').length).toBe(times)
    expect(screen.queryAllByText(/0\.00/).length).toBe(0)
  })

  it('does so in an Indian store, with paise', async () => {
    await show(Page)
    expect(screen.getAllByText('From ₹10.90').length).toBe(times)
    expect(screen.getAllByText('₹3.50').length).toBe(times)
  })
})
