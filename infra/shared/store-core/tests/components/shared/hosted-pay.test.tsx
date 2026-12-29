import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import { renderHook, waitFor } from '@testing-library/react'
import { isHosted, openHostedCheckout, useHostedAvailable } from '@/components/shared/hosted-pay'
import PaypalPayRow, { PaypalDeclined, usePaypalAvailable } from '@/components/shared/PaypalPayRow'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('payment on the company page', () => {
  it('never asks from an Indian store', async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({ available: true }) }))
    vi.stubGlobal('fetch', fetchMock)
    const { result } = renderHook(() => usePaypalAvailable(false))
    expect(result.current).toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('asks the company route abroad', async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({ available: true }) }))
    vi.stubGlobal('fetch', fetchMock)
    const { result } = renderHook(() => useHostedAvailable('paypal', true))
    await waitFor(() => expect(result.current).toBe(true))
    expect((fetchMock.mock.calls as unknown[][])[0][0]).toBe('/api/paypal/status')
  })

  it('gives the error text when the page cannot be opened', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, json: async () => ({ error: 'nope' }) })))
    expect(await openHostedCheckout('paypal', { draftToken: 'd', ordersPath: '/o', cancelPath: '/c' })).toBe('nope')
    expect(isHosted('paypal') && isHosted('stripe') && !isHosted('upi')).toBe(true)
  })

  it('the row selects, and the declined notice shows only after a declined return', () => {
    const onSelect = vi.fn()
    render(<PaypalPayRow checked={false} onSelect={onSelect} />)
    fireEvent.click(screen.getByTestId('paypal-pay-row').querySelector('input')!)
    expect(onSelect).toHaveBeenCalled()
    cleanup()
    vi.stubGlobal('location', { ...window.location, search: '?payment=declined' })
    render(<PaypalDeclined />)
    expect(screen.getByTestId('paypal-declined')).toBeTruthy()
  })
})
