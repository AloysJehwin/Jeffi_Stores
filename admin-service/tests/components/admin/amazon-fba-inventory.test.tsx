import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import AmazonFbaInventory from '@admin/app/(admin)/admin/amazon/_components/AmazonFbaInventory'

const respond = (ok: boolean, body: unknown) => {
  const fetch = vi.fn(async () => ({ ok, json: async () => body }))
  vi.stubGlobal('fetch', fetch)
  return fetch
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('AmazonFbaInventory', () => {
  it('lists what Amazon holds, read from the orders tab of the console', async () => {
    const fetch = respond(true, { data: { fba: [{ sku: 'FBA-1', fnsku: 'X00A', asin: 'B01', name: 'Hex bolt', fulfillable: 12, total: 15 }] } })
    render(<AmazonFbaInventory />)
    expect(await screen.findByText('Hex bolt')).toBeTruthy()
    expect(fetch).toHaveBeenCalledWith('/api/admin/amazon/console?tab=orders', expect.anything())
  })

  it('shows the error instead of an empty list', async () => {
    respond(false, { error: 'Connect Amazon first.' })
    render(<AmazonFbaInventory />)
    expect(await screen.findByText('Connect Amazon first.')).toBeTruthy()
  })
})
