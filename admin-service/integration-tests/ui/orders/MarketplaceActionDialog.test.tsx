// The courier of a marketplace shipment: picked from the attached list, or any other name typed in.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

vi.mock('@/contexts/AdminScopesContext', async importOriginal => ({ ...(await importOriginal<object>()), useCanWrite: () => true }))

import type { ActionSpec } from '@/lib/marketplace/fulfilment-contract'
import MarketplaceActionDialog from '@admin/app/(admin)/admin/orders/[id]/_components/MarketplaceActionDialogs'

const SHIP: ActionSpec = { action: 'ship', label: 'Ship', needs: ['tracking'] }
const fetchMock = vi.fn()
const onDone = vi.fn()
const courier = () => screen.getByRole('combobox', { name: 'Courier' })

/** The courier sent once the tracking number is in and the main button is pressed. */
async function sentCourier() {
  const send = screen.getByRole('button', { name: 'Ship' })
  expect(send).toBeDisabled()
  fireEvent.change(screen.getByLabelText('Tracking number'), { target: { value: 'AWB1' } })
  fireEvent.click(send)
  await waitFor(() => expect(onDone).toHaveBeenCalledWith('Sent.'))
  const [url, init] = fetchMock.mock.calls[0]
  expect(url).toBe('/api/admin/orders/o1/marketplace/action')
  const { tracking } = JSON.parse(init.body)
  expect(tracking.trackingNumber).toBe('AWB1')
  return tracking.courier
}

describe('MarketplaceActionDialog, tracking', () => {
  beforeEach(() => {
    fetchMock.mockReset().mockResolvedValue({ ok: true, json: async () => ({ ok: true, message: 'Sent.' }) })
    vi.stubGlobal('fetch', fetchMock)
    render(<MarketplaceActionDialog orderId="o1" channelName="Shop" spec={SHIP} onClose={() => {}} onDone={onDone} />)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('sends a courier picked from the list', async () => {
    fireEvent.click(courier())
    fireEvent.click(screen.getByRole('option', { name: 'Blue Dart' }))
    expect(courier()).toHaveValue('Blue Dart')
    expect(await sentCourier()).toBe('Blue Dart')
  })

  it('sends a courier that is not on the list as typed', async () => {
    fireEvent.change(courier(), { target: { value: 'City Riders ' } })
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(await sentCourier()).toBe('City Riders')
  })
})
