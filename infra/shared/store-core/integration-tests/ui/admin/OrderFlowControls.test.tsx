import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const showToast = vi.fn()
const confirmFn = vi.fn()
const refresh = vi.fn()
let canWrite = true
let isIndia = true
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }) }))
vi.mock('@/hooks/useStoreIsIndia', () => ({ useStoreIsIndia: () => isIndia }))
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => confirmFn }))
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => canWrite }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }))
vi.mock('@/components/admin/AdminSelect', () => ({
  default: ({ value, options, onChange, disabled, ariaLabel }: any) => (
    <select aria-label={ariaLabel} value={value} disabled={disabled} onChange={e => onChange(e.target.value)}>
      {options.map((o: any) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  ),
}))

import OrderFlowControls from '@/components/admin/site-controls/OrderFlowControls'

const fetchMock = vi.fn()
const props = { initialStatus: 'confirmed' as const, initialValidation: true, validationLocked: false, initialAutoAwb: false, withoutSync: 3 }

beforeEach(() => {
  vi.clearAllMocks()
  canWrite = true
  isIndia = true
  fetchMock.mockResolvedValue({ ok: true, json: async () => ({ stockSync: { switched: 3 } }) })
  vi.stubGlobal('fetch', fetchMock)
})

describe('OrderFlowControls', () => {
  it('asks before going to processing with products not synced, then saves', async () => {
    confirmFn.mockResolvedValue(true)
    render(<OrderFlowControls {...props} />)
    fireEvent.change(screen.getByLabelText('Status of a new order'), { target: { value: 'processing' } })
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(confirmFn).toHaveBeenCalledWith(expect.objectContaining({ title: 'Switch on stock sync for every product?' }))
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ key: 'order_default_status', value: 'processing' })
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Status of a new order saved. Stock sync switched on for 3 products.', 'success'))
  })

  it('saves nothing when the owner backs out', async () => {
    confirmFn.mockResolvedValue(false)
    render(<OrderFlowControls {...props} />)
    fireEvent.change(screen.getByLabelText('Status of a new order'), { target: { value: 'processing' } })
    await waitFor(() => expect(confirmFn).toHaveBeenCalled())
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('says what the sales channels will show before stock validation changes, in one question', async () => {
    confirmFn.mockResolvedValue(true)
    const { unmount } = render(<OrderFlowControls {...props} channelListings={12} />)
    expect(screen.getByText(/Sales channels such as Amazon and Flipkart show your inventory/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('switch', { name: 'Stock validation' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(confirmFn.mock.calls).toEqual([[expect.objectContaining({ title: 'Switch off stock validation?', message: expect.stringContaining('sales channels (12) go by numbers of their own'), confirmLabel: 'Switch off and save' })]])
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ key: 'feature_inventory_validation_enabled', value: 'false' })
    expect(screen.getByText(/Each sales channel keeps its own stock numbers/)).toBeInTheDocument()
    unmount()
    confirmFn.mockClear()
    render(<OrderFlowControls {...props} initialStatus="processing" initialValidation={false} channelListings={12} />)
    fireEvent.click(screen.getByRole('switch', { name: 'Stock validation' }))
    await waitFor(() => expect(confirmFn).toHaveBeenCalledTimes(1))
    expect(confirmFn).toHaveBeenCalledWith(expect.objectContaining({ title: 'Switch on stock sync for every product?', message: expect.stringContaining('show your inventory again') }))
  })

  it('shows the unsynced products in processing and switches them all on', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ switched: 3 }) })
    render(<OrderFlowControls {...props} initialStatus="processing" />)
    expect(screen.getByText(/3 products have stock sync off/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Switch on for every product' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/admin/settings/stock-sync', expect.objectContaining({ method: 'POST' })))
    await waitFor(() => expect(refresh).toHaveBeenCalled())
  })

  it('offers to restore the earlier stock settings once validation no longer forces sync', async () => {
    confirmFn.mockResolvedValue(true)
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ restored: 2 }) })
    render(<OrderFlowControls {...props} restorable={2} />)
    fireEvent.click(screen.getByRole('button', { name: 'Restore previous stock settings' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/admin/settings/stock-sync', expect.objectContaining({ method: 'DELETE' })))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Earlier stock settings restored for 2 products.', 'success'))
  })

  it('offers no restore while orders go straight to processing with stock checks', () => {
    render(<OrderFlowControls {...props} initialStatus="processing" restorable={2} />)
    expect(screen.queryByRole('button', { name: 'Restore previous stock settings' })).not.toBeInTheDocument()
  })

  it('is read-only without settings:write', () => {
    canWrite = false
    render(<OrderFlowControls {...props} initialStatus="processing" />)
    expect(screen.getByLabelText('Status of a new order')).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Switch on for every product' })).not.toBeInTheDocument()
  })

  it('offers the automatic shipment only to an Indian store', () => {
    const { unmount } = render(<OrderFlowControls {...props} />)
    expect(screen.getByText('Create the shipment automatically')).toBeInTheDocument()
    unmount()
    isIndia = false
    render(<OrderFlowControls {...props} />)
    expect(screen.queryByText('Create the shipment automatically')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Status of a new order')).toBeInTheDocument()
  })
})
