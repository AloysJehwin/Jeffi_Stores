import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { asAdmin } from '../_support'

const ID = '0f6c1f9e-6a51-4a0c-8b1e-7a4d2f5b9c10'
const DRAFT = '7c0f7a52-3a8e-4c1f-9b57-0d3a4d5e6f70'
let live = true

vi.mock('next/navigation', () => ({
  notFound: () => { throw new Error('NEXT_NOT_FOUND') },
  redirect: (to: string) => { throw new Error(`redirect ${to}`) },
  usePathname: () => '/admin',
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), back: vi.fn() }),
}))
const db = vi.hoisted(() => ({ queryOne: vi.fn(), queryMany: vi.fn() }))
vi.mock('@/lib/shared/db', () => db)
vi.mock('@/lib/queries', () => ({ getAllCategories: async () => [] }))
vi.mock('@/lib/tenancy/get-host', () => ({ getHost: async () => 'admin.shop.test' }))
vi.mock('@/lib/auth/admin-auth', () => ({ getAdminSession: async () => null }))
vi.mock('@/lib/admin/draft-locks', () => ({ initialDraftLock: async () => null }))
vi.mock('@/lib/admin/draft-branches', () => ({
  draftBehind: async () => null,
  draftsOf: async () => [],
  getDraftRow: async () => ({ id: DRAFT, category_id: ID, brand_id: ID, title: null, fields: { is_active: false } }),
}))
vi.mock('@/lib/catalog/category-draft', () => ({ categoryDrafts: {} }))
vi.mock('@/lib/catalog/brand-draft', () => ({ brandDrafts: {} }))
vi.mock('@admin/app/(admin)/admin/categories/[id]/edit/actions', () => ({ updateCategory: vi.fn() }))
vi.mock('@admin/app/(admin)/admin/brands/[id]/edit/actions', () => ({ updateBrand: vi.fn() }))
vi.mock('@/components/admin/drafts/DraftBehindBanner', () => ({ default: () => null }))
vi.mock('@/components/admin/drafts/MergeOnLoad', () => ({ default: () => null }))
vi.mock('@/components/admin/translations/RecordTabs', () => ({ default: ({ children }: any) => <>{children}</> }))
vi.mock('@/components/admin/translations/TranslationsPanel', () => ({ default: () => null }))
vi.mock('@/components/admin/MobileEditBlock', () => ({ default: ({ children }: any) => <>{children}</> }))
vi.mock('@/components/admin/CategoryForm', () => ({ default: ({ onSale }: any) => <output>{`goes off sale: ${onSale ?? 0}`}</output> }))
vi.mock('@/components/admin/BrandForm', () => ({ default: ({ onSale }: any) => <output>{`goes off sale: ${onSale ?? 0}`}</output> }))

import EditCategoryPage from '@admin/app/(admin)/admin/categories/[id]/edit/page'
import EditBrandPage from '@admin/app/(admin)/admin/brands/[id]/edit/page'

const show = async (Page: typeof EditCategoryPage) =>
  render(asAdmin(await Page({ params: Promise.resolve({ id: ID }), searchParams: Promise.resolve({ draft: DRAFT }) })))

describe('the edit forms know how many products go off sale', () => {
  beforeEach(() => {
    live = true
    db.queryOne.mockImplementation(async (sql: string) => ({ id: ID, name: 'Walk Stationery', is_active: live, ...(/AS on_sale/.test(sql) && { on_sale: 4 }) }))
    db.queryMany.mockResolvedValue([
      { category_id: ID, parent_category_id: null, count: '3', on_sale: 2 },
      { category_id: 'sub', parent_category_id: ID, count: '3', on_sale: 3 },
      { category_id: 'other', parent_category_id: null, count: '9', on_sale: 9 },
    ])
  })

  it("a category: its own and its sub-categories' products", async () => {
    await show(EditCategoryPage)
    expect(screen.getByText('goes off sale: 5')).toBeInTheDocument()
  })

  it('a brand: the number of the list', async () => {
    await show(EditBrandPage)
    expect(screen.getByText('goes off sale: 4')).toBeInTheDocument()
  })

  it('none when it is off already', async () => {
    live = false
    for (const Page of [EditCategoryPage, EditBrandPage]) {
      const { unmount } = await show(Page)
      expect(screen.getByText('goes off sale: 0')).toBeInTheDocument()
      unmount()
    }
  })
})
