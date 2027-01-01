import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'

const { session, read } = vi.hoisted(() => ({ session: vi.fn(), read: vi.fn() }))
vi.mock('@/lib/auth/admin-auth', () => ({ getAdminSession: session }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: (_role: string, scopes: string[], scope: string) => scopes.includes(scope) }))
vi.mock('@/lib/shared/admin-product-analytics', () => ({ getProductAnalyticsData: read }))
vi.mock('@/lib/tenancy/get-host', () => ({ getHost: async () => 'localhost' }))
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`)
  },
  notFound: () => {
    throw new Error('not found')
  },
}))
vi.mock('@admin/app/(admin)/admin/products/[id]/analytics/ProductAnalyticsClient', () => ({ default: () => null }))

import Loading from '@admin/app/(admin)/admin/products/[id]/analytics/loading'
import ProductAnalyticsPage from '@admin/app/(admin)/admin/products/[id]/analytics/page'

const ID = '11111111-1111-4111-8111-111111111111'
const open = () => ProductAnalyticsPage({ params: Promise.resolve({ id: ID }) })

describe('the analysis page of a product', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    read.mockResolvedValue({ product: { name: 'Widget' } })
  })

  it('is only for who may see products', async () => {
    session.mockResolvedValue(null)
    await expect(open()).rejects.toThrow('/login')
    session.mockResolvedValue({ role: 'staff', scopes: ['orders:read'] })
    await expect(open()).rejects.toThrow('/home')
    expect(read).not.toHaveBeenCalled()
  })

  it('reads profit and stock only for who may see them', async () => {
    session.mockResolvedValue({ role: 'staff', scopes: ['products:read'] })
    await open()
    expect(read).toHaveBeenLastCalledWith(ID, 30, { money: false, stock: false })
    session.mockResolvedValue({ role: 'staff', scopes: ['products:read', 'financial:read', 'inventory:read'] })
    await open()
    expect(read).toHaveBeenLastCalledWith(ID, 30, { money: true, stock: true })
  })

  it('says so when the product is gone', async () => {
    session.mockResolvedValue({ role: 'staff', scopes: ['products:read'] })
    read.mockResolvedValue(null)
    await expect(open()).rejects.toThrow('not found')
  })

  it('loads in the shape of the page', () => {
    const html = renderToStaticMarkup(<Loading />)
    for (const text of ['Sales', 'Pieces sold', 'Price now', 'Price and sales', 'Traffic', 'Recent Buyers']) expect(html).toContain(text)
    // Who may see profit and stock is not known yet: nothing of them shows.
    expect(html).not.toContain('Profit')
  })
})
