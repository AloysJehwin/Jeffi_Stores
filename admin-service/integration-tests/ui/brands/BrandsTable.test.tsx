import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { asMember } from '../_support'

const refresh = vi.fn()
const router = { refresh, push: vi.fn(), replace: vi.fn() }
const sp = new URLSearchParams('tab=list')
vi.mock('next/navigation', () => ({ useRouter: () => router, useSearchParams: () => sp, usePathname: () => '/admin/brands' }))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
const showToast = vi.fn()
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }), useToastOptional: () => ({ showToast }) }))
vi.mock('@/components/ui/HoverCard', () => ({ default: ({ trigger }: any) => <div>{trigger}</div> }))
vi.mock('@/components/admin/RowActions', () => ({ default: () => null }))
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
  })
})
