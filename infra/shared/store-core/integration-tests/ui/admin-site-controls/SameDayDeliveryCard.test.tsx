import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

// SameDayDeliveryCard: loads GET /api/admin/same-day-settings, edits the fast-delivery settings, saves with PUT.
// The times are kit TimeSelect comboboxes: they show the time as text, not an input value.

const showToast = vi.fn<(...a: any[]) => any>()
vi.mock('@/contexts/ToastContext', () => ({
  useToast: () => ({ showToast }),
  useToastOptional: () => ({ showToast }),
}))

let canWrite = true
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => canWrite }))
let isIndia = true
vi.mock('@/hooks/useStoreIsIndia', () => ({ useStoreIsIndia: () => isIndia }))

import SameDayDeliveryCard from '@/components/admin/site-controls/SameDayDeliveryCard'
import { SAME_DAY_DEFAULTS } from '@/lib/shipping/same-day-settings'

const settings = { ...SAME_DAY_DEFAULTS, enabled: true, cutoff: '13:00', markupFlat: 40, pincodes: ['492001', '492004'] }

function routedFetch(opts: { connected?: boolean } = {}) {
  return vi.fn<(...a: any[]) => any>().mockImplementation((_url: string, init?: any) => {
    if (init?.method === 'PUT') {
      const body = JSON.parse(init.body)
      return Promise.resolve({ ok: true, json: async () => ({ settings: body.settings }) })
    }
    return Promise.resolve({
      ok: true,
      json: async () => ({
        settings,
        defaults: SAME_DAY_DEFAULTS,
        warehouses: [{ id: '11111111-1111-4111-8111-111111111111', name: 'Main', pincode: '492001', is_default: true, delhivery_synced: true }],
        delhiveryConnected: opts.connected !== false,
      }),
    })
  })
}

describe('SameDayDeliveryCard', () => {
  beforeEach(() => {
    showToast.mockReset()
    canWrite = true
    isIndia = true
  })

  it('shows a load error when the settings cannot be fetched', async () => {
    vi.stubGlobal('fetch', vi.fn<(...a: any[]) => any>().mockResolvedValue({ ok: false, json: async () => ({}) }))
    render(<SameDayDeliveryCard />)
    await waitFor(() => expect(screen.getByText('Failed to load')).toBeInTheDocument())
  })

  it('renders the loaded settings', async () => {
    vi.stubGlobal('fetch', routedFetch())
    render(<SameDayDeliveryCard />)
    await waitFor(() => expect(screen.getByLabelText('Order cut-off')).toHaveTextContent('13:00'))
    expect(screen.getByDisplayValue('492001, 492004')).toBeInTheDocument()
    expect(screen.getByText('Example: a ₹100 Delhivery rate is charged ₹140 at checkout.')).toBeInTheDocument()
    expect(screen.queryByText(/Connect your Delhivery account/)).not.toBeInTheDocument()
  })

  it('warns when Delhivery is not connected', async () => {
    vi.stubGlobal('fetch', routedFetch({ connected: false }))
    render(<SameDayDeliveryCard />)
    await waitFor(() => expect(screen.getByText(/Connect your Delhivery account/)).toBeInTheDocument())
  })

  it('saves the edited pincodes as a list and toasts Saved', async () => {
    const fetchMock = routedFetch()
    vi.stubGlobal('fetch', fetchMock)
    render(<SameDayDeliveryCard />)
    await waitFor(() => expect(screen.getByDisplayValue('492001, 492004')).toBeInTheDocument())
    fireEvent.change(screen.getByLabelText('Pincodes'), { target: { value: '492001\n492010, 492010' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Saved', 'success'))
    const put = fetchMock.mock.calls.find(c => c[1]?.method === 'PUT')
    expect(JSON.parse(put![1].body).settings).toMatchObject({ enabled: true, cutoff: '13:00', pincodes: ['492001', '492010', '492010'] })
  })

  it('hides the actions when the admin cannot write', async () => {
    canWrite = false
    vi.stubGlobal('fetch', routedFetch())
    render(<SameDayDeliveryCard />)
    await waitFor(() => expect(screen.getByLabelText('Order cut-off')).toBeDisabled())
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument()
  })

  it('renders nothing and loads nothing for a store abroad', () => {
    isIndia = false
    const fetchMock = routedFetch()
    vi.stubGlobal('fetch', fetchMock)
    const { container } = render(<SameDayDeliveryCard />)
    expect(container).toBeEmptyDOMElement()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
