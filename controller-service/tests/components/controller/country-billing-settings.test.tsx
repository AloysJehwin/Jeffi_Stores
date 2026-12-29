import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }))
vi.mock('@/components/admin/kit/toast', () => ({ useActionToast: () => toast }))

import CountryBillingSettings, { type BillingSettingsView } from '@controller/app/(controller)/controller/pricing/CountryBillingSettings'

const founder: BillingSettingsView = { billed: ['INR'], canDecide: true, lut: null, lutYear: '2026-27' }
let calls: { url: string; body: unknown }[] = []
let answer: { ok: boolean; status: number; data: unknown } = { ok: true, status: 200, data: { ok: true } }
beforeEach(() => {
  calls = []
  answer = { ok: true, status: 200, data: { ok: true } }
  vi.clearAllMocks()
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    calls.push({ url, body: init.body ? JSON.parse(String(init.body)) : null })
    return { ok: answer.ok, status: answer.status, json: async () => answer.data } as Response
  }))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('CountryBillingSettings', () => {
  it('lets the founder tick the currencies charged, rupees always on', async () => {
    const saved = vi.fn()
    render(<CountryBillingSettings view={founder} onSaved={saved} />)
    const inr = screen.getByTestId('charge-INR') as HTMLInputElement
    expect([inr.checked, inr.disabled]).toEqual([true, true])
    expect(screen.queryByTestId('charge-JPY')).toBeNull()
    fireEvent.click(screen.getByTestId('charge-USD'))
    fireEvent.click(screen.getByRole('button', { name: 'Save currencies' }))
    await waitFor(() => expect(calls[0]).toEqual({ url: '/api/admin/ecom/country-prices/billing', body: { currencies: ['INR', 'USD'] } }))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Currencies saved'))
    expect(saved).toHaveBeenCalled()
  })

  it('says invoices abroad stop without a LUT for this year, and saves one', async () => {
    render(<CountryBillingSettings view={founder} onSaved={() => {}} />)
    expect(document.body.textContent).toContain('No LUT for 2026-27: stores abroad get no invoice until one is entered.')
    fireEvent.click(screen.getByRole('button', { name: '2027-28' }))
    fireEvent.change(screen.getByLabelText('LUT number'), { target: { value: 'AD330426000123X' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save LUT' }))
    await waitFor(() => expect(calls[0].body).toEqual({ lut: { number: 'AD330426000123X', year: '2027-28' } }))
    cleanup()
    render(<CountryBillingSettings view={{ ...founder, lut: { number: 'AD330426000123X', year: '2026-27' } }} onSaved={() => {}} />)
    expect(document.body.textContent).not.toContain('No LUT for')
  })

  it('keeps a letter for each financial year, showing the one of the year picked', async () => {
    const luts = { '2025-26': 'AD330425000999X', '2026-27': 'AD330426000123X' }
    render(<CountryBillingSettings view={{ ...founder, lut: { number: luts['2026-27'], year: '2026-27' }, luts }} onSaved={() => {}} />)
    const field = screen.getByLabelText('LUT number') as HTMLInputElement
    expect(field.value).toBe('AD330426000123X')
    expect(document.body.textContent).not.toContain('No LUT for')
    fireEvent.click(screen.getByRole('button', { name: '2025-26' }))
    expect(field.value).toBe('AD330425000999X')
    fireEvent.click(screen.getByRole('button', { name: '2027-28' }))
    expect(field.value).toBe('')
    fireEvent.click(screen.getByRole('button', { name: '2025-26' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save LUT' }))
    await waitFor(() => expect(calls[0].body).toEqual({ lut: { number: 'AD330425000999X', year: '2025-26' } }))
  })

  it('shows staff the settings without letting them change anything', async () => {
    render(<CountryBillingSettings view={{ ...founder, canDecide: false, billed: ['INR', 'EUR'] }} onSaved={() => {}} />)
    expect((screen.getByTestId('charge-EUR') as HTMLInputElement).checked).toBe(true)
    expect((screen.getByTestId('charge-USD') as HTMLInputElement).disabled).toBe(true)
    expect(screen.queryByRole('button', { name: 'Save currencies' })).toBeNull()
    expect(screen.getAllByText('Only the founder can change this.')).toHaveLength(2)
  })

  it('names the refusal when the server says the founder only', async () => {
    answer = { ok: false, status: 403, data: { error: 'founderOnly' } }
    render(<CountryBillingSettings view={founder} onSaved={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Save currencies' }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Only the founder can do this.'))
  })
})
