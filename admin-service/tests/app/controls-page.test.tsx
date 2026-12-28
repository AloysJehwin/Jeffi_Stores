import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'

// The page is the store owner's, as every Controls route: anyone else sees why, and nothing is loaded for them.
const h = vi.hoisted(() => ({ role: null as string | null }))
vi.mock('next/headers', () => ({ headers: async () => new Headers(h.role ? { 'x-user-role': h.role } : {}) }))
vi.mock('@/lib/queries', () => ({
  getAllCategories: vi.fn(async () => [{ id: 'c1', name: 'Tools', parent_category_id: null }]),
  getAllBrands: vi.fn(async () => {
    throw new Error('brands down')
  }),
}))
vi.mock('@/lib/catalog/product-attribute-filters', () => ({ getSpecFilterFields: vi.fn(async () => []) }))
vi.mock('@admin/app/(admin)/admin/controls/ControlsClient', () => ({ default: (props: unknown) => <pre data-testid="controls">{JSON.stringify(props)}</pre> }))

import ControlsPage from '@admin/app/(admin)/admin/controls/page'
import { getAllCategories } from '@/lib/queries'

beforeEach(() => vi.clearAllMocks())
afterEach(cleanup)

describe('Controls page', () => {
  it.each(['admin', 'moderator', 'administrator', 'service_account', null])('shows %s that Controls is the store owner’s', async role => {
    h.role = role
    render(await ControlsPage())
    expect(screen.getByText('Only for the store owner')).toBeTruthy()
    expect(screen.getByText('Bulk changes to products, categories and brands can only be made by the store owner.')).toBeTruthy()
    expect(screen.queryByTestId('controls')).toBeNull()
    expect(getAllCategories).not.toHaveBeenCalled()
  })

  it('opens Controls for the store owner, even when a list fails to load', async () => {
    h.role = 'super_admin'
    render(await ControlsPage())
    expect(JSON.parse(screen.getByTestId('controls').textContent!)).toEqual({
      categories: [{ id: 'c1', name: 'Tools', parent_category_id: null }],
      brands: [],
      specFields: [],
    })
  })
})
