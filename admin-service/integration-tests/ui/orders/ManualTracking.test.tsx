import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), back: vi.fn() }), usePathname: () => '/admin/orders/o1' }))
vi.mock('@/contexts/AdminScopesContext', async importOriginal => ({
  ...(await importOriginal<object>()),
  useCanWrite: () => true,
  RequireWrite: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}))
const showToast = vi.fn<(...a: any[]) => any>()
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }), useToastOptional: () => ({ showToast }) }))
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => async () => false }))
let region: Record<string, unknown> | undefined
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/contexts/StoreConfigContext')>()
  return { ...actual, useStoreConfig: () => ({ ...actual.useStoreConfig(), region }) }
})
const GERMANY = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false }

import { ManualTrackingUpdates, TrackingDialog } from '@admin/app/(admin)/admin/orders/[id]/_components/ManualTracking'

const update = { id: 'u1', status: 'in_transit' as const, location: 'Leipzig', note: null, happenedAt: '2026-12-24T09:30:00.000Z', source: 'merchant' as const }

describe('TrackingDialog', () => {
  const carriers = () => {
    const { unmount } = render(<TrackingDialog orderId="o1" shipment={null} onClose={() => {}} />)
    fireEvent.click(screen.getByRole('combobox', { name: 'Carrier' }))
    const names = screen.getAllByRole('option').map(o => o.textContent)
    unmount()
    return names
  }

  it("offers India's own carriers in an Indian store only", () => {
    region = undefined
    expect(carriers()).toEqual(expect.arrayContaining(['DHL Paket', 'India Post', 'DTDC']))
    region = GERMANY
    expect(carriers()).toContain('DHL Paket')
    expect(carriers()).not.toEqual(expect.arrayContaining(['India Post']))
    expect(carriers()).not.toEqual(expect.arrayContaining(['DTDC']))
  })
})

describe('ManualTrackingUpdates', () => {
  beforeEach(() => {
    region = undefined
  })

  it("shows an update and opens it for editing on the store's clock abroad", () => {
    region = GERMANY
    render(<ManualTrackingUpdates orderId="o1" updates={[update]} canWrite />)
    expect(screen.getByText(/10:30/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Edit update' }))
    // The row and the picker both read 10:30 in Berlin.
    expect(screen.getAllByText(/10:30/)).toHaveLength(2)
  })

  it('saves a day picked in "When" without "Confirm" in the calendar', async () => {
    region = GERMANY
    const fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({ ok: true }) }))
    vi.stubGlobal('fetch', fetchMock)
    render(<ManualTrackingUpdates orderId="o1" updates={[update]} canWrite />)
    fireEvent.click(screen.getByRole('button', { name: 'Edit update' }))
    fireEvent.click(screen.getAllByText(/10:30/)[1])
    fireEvent.click(screen.getByRole('button', { name: '10' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('/api/admin/orders/o1/tracking-updates/u1')
    expect(JSON.parse(String(init.body))).toMatchObject({ status: 'in_transit', happenedAt: '2026-12-10T09:30:00.000Z' })
    vi.unstubAllGlobals()
  })

  it("keeps India's clock in an Indian store", () => {
    render(<ManualTrackingUpdates orderId="o1" updates={[update]} canWrite />)
    expect(screen.queryByText(/10:30/)).toBeNull()
  })
})
