// WCAG 2.2 AA checks (axe): the open mobile drawer and a product listing with filters and sort.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { expectNoViolations } from '../../helpers/axe'

const push = vi.fn()
vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ push, replace: push }), useSearchParams: () => new URLSearchParams() }))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: null, logout: vi.fn() }) }))
vi.mock('@/contexts/CartContext', () => ({ useCart: () => ({ cartCount: 0 }) }))
vi.mock('@/contexts/WishlistContext', () => ({ useWishlist: () => ({ count: 0 }) }))
vi.mock('@/contexts/StoreConfigContext', () => ({ useStoreConfig: () => ({ identity: { name: 'Halo', logoUrl: null }, chrome: undefined }) }))
vi.mock('@/components/ThemeToggle', () => ({ default: () => <button type="button">Theme</button> }))
vi.mock('@/components/visitor/CookieConsentBanner', () => ({ CookieSettingsLink: () => <button type="button">Cookie settings</button> }))

import MobileDrawer from '@/components/visitor/MobileDrawer'
import FilterSidebar from '@/components/visitor/FilterSidebar'
import SortDropdown from '@/components/visitor/SortDropdown'
import ListPagination from '@/components/visitor/ListPagination'

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ categories: [] }) }))
})

describe('axe: drawer and listing', () => {
  it('the open MobileDrawer is a labelled modal dialog with no violations', async () => {
    render(<MobileDrawer isOpen onClose={vi.fn()} />)
    const dialog = screen.getByRole('dialog', { name: 'Menu' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    await expectNoViolations(dialog)
  })

  it('FilterSidebar exposes expanded and pressed state and labelled price fields', async () => {
    const facets: any = {
      brands: [{ id: 'b1', name: 'Halo', count: 4 }],
      colors: [{ value: 'Red', hex: '#ff0000', count: 3 }],
      grades: [], materials: [], finishes: [], compliances: [], origins: [],
      inStockCount: 12, onSaleCount: 5, priceMin: 99, priceMax: 12500, variantTypes: [], variantValues: [], specFacets: [],
    }
    const { container } = render(<FilterSidebar facets={facets} />)
    expect(screen.getByRole('button', { name: /Availability/ })).toHaveAttribute('aria-expanded')
    expect(screen.getByLabelText('Min')).toBeInTheDocument()
    await expectNoViolations(container)
  })

  it('SortDropdown and ListPagination have no violations', async () => {
    const { container } = render(
      <>
        <SortDropdown basePath="/products" />
        <ListPagination page={2} pageSize={20} total={90} onChange={vi.fn()} />
      </>,
    )
    await expectNoViolations(container)
  })
})
