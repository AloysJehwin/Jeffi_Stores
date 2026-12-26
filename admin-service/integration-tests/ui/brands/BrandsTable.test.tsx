import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import { asMember } from '../_support'

const refresh = vi.fn()
const router = { refresh, push: vi.fn(), replace: vi.fn() }
const sp = new URLSearchParams('tab=list')
vi.mock('next/navigation', () => ({ useRouter: () => router, useSearchParams: () => sp, usePathname: () => '/admin/brands' }))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
const showToast = vi.fn()
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }), useToastOptional: () => ({ showToast }) }))
vi.mock('@/components/ui/HoverCard', () => ({ default: ({ trigger }: any) => <div>{trigger}</div> }))
const confirm = vi.fn<(o: any) => Promise<boolean>>()
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => confirm }))

import BrandsTable from '@admin/app/(admin)/admin/brands/_components/BrandsTable'

const brand = (over: Record<string, unknown> = {}): any => ({
  id: 'b1', name: 'Acme', slug: 'acme', description: null, website: null, logo_url: 'https://cdn.test/acme.png', is_active: true,
  return_allowed: true, return_window_days: 14, replacement_allowed: true, replacement_window_days: 7, ...over,
})
const fetchMock = vi.fn()
const sent = () => fetchMock.mock.calls.map(c => [c[0], c[1].method, JSON.parse(c[1].body)])
const draw = (row: any, wide: boolean) => {
  window.matchMedia = ((q: string) => ({ matches: wide, media: q, addEventListener() {}, removeEventListener() {} })) as any
  return render(asMember(<BrandsTable brands={[row]} total={1} page={1} pageSize={25} backUrl="/admin/brands?tab=list" />, ['brands:write']))
}
const inTheTable = async (row: any, chip: string) => {
  draw(row, true)
  fireEvent.click(screen.getByRole('button', { name: chip }))
}
/** The card's More button, the sheet's actions, the action. */
const onThePhone = async (row: any, action: string) => {
  draw(row, false)
  fireEvent.click(screen.getByRole('button', { name: /More.*Acme/ }))
  fireEvent.click(await screen.findByRole('button', { name: 'Actions' }))
  fireEvent.click(await screen.findByRole('button', { name: action }))
}

describe('BrandsTable: the pencil', () => {
  it('asks to create a draft and opens the form with it', async () => {
    vi.clearAllMocks()
    fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => ({ success: true, draftId: 'd1' }) })
    vi.stubGlobal('fetch', fetchMock)
    vi.stubGlobal('IntersectionObserver', class { observe() {} unobserve() {} disconnect() {} })
    draw(brand(), true)
    fireEvent.click(screen.getByRole('button', { name: 'Edit Brand' }))
    expect(await screen.findByRole('dialog', { name: 'Create draft to edit' })).toHaveTextContent('Acme')
    fireEvent.click(screen.getByRole('button', { name: 'Create Draft & Edit' }))
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/admin/brands/b1/edit?back=%2Fadmin%2Fbrands%3Ftab%3Dlist&draft=d1'))
    expect(fetchMock).toHaveBeenCalledWith('/api/admin/brands/b1/draft', { method: 'POST' })
  })
})

describe('BrandsTable: the switch', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    confirm.mockResolvedValue(true)
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({}) })
    vi.stubGlobal('fetch', fetchMock)
    vi.stubGlobal('IntersectionObserver', class { observe() {} unobserve() {} disconnect() {} })
  })

  it.each([['table', inTheTable, 'Inactive'], ['phone', onThePhone, 'Activate']] as const)('sends nothing else about the brand: %s', async (_where, click, on) => {
    await click(brand({ is_active: false }), on)
    await waitFor(() => expect(sent()).toEqual([['/api/admin/brands/b1', 'PATCH', { is_active: true }]]))
    expect(confirm).not.toHaveBeenCalled()
  })

  it.each([['table', inTheTable, 'Active'], ['phone', onThePhone, 'Deactivate']] as const)('off asks first, naming the products that go with it: %s', async (_where, click, off) => {
    confirm.mockResolvedValue(false)
    await click(brand({ on_sale: 12 }), off)
    await waitFor(() => expect(confirm).toHaveBeenCalledWith({
      title: 'Take Acme off sale?', message: '12 products go off sale with it.', confirmLabel: 'Take off sale',
    }))
    expect(sent()).toEqual([])
  })

  it.each([['table', inTheTable, 'Active'], ['phone', onThePhone, 'Deactivate']] as const)('goes off after a yes, and at once with nothing on sale: %s', async (_where, click, off) => {
    await click(brand({ on_sale: 1 }), off)
    await waitFor(() => expect(sent()).toEqual([['/api/admin/brands/b1', 'PATCH', { is_active: false }]]))
    expect(confirm.mock.calls[0][0].message).toBe('1 product goes off sale with it.')
    cleanup()
    vi.clearAllMocks()
    await click(brand({ on_sale: 0 }), off)
    await waitFor(() => expect(sent().length).toBe(1))
    expect(confirm).not.toHaveBeenCalled()
  })
})
