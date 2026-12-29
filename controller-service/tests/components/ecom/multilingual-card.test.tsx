import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import type { MultilingualState } from '@controller/lib/ecom/multilingual-state'

const ui = vi.hoisted(() => ({ showToast: vi.fn(), confirm: vi.fn(async (_o: any) => true) }))
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: ui.showToast }) }))
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => ui.confirm }))

import MultilingualCard from '@controller/app/(ecom)/ecom/dashboard/showcase/[siteId]/MultilingualCard'

const state = (o: Partial<MultilingualState>): MultilingualState => ({ priceInr: 99, lineStatus: null, endsAt: null, checkoutUrl: null, active: false, canAdd: true, ...o })
const sw = () => screen.getByRole('switch') as HTMLButtonElement

describe('MultilingualCard', () => {
  it('is off with the price on offer when the line is not on the bill', () => {
    render(<MultilingualCard siteId="s1" tenantSlug="ecom" languages="Hindi and Tamil" initial={state({})} />)
    expect(sw().getAttribute('aria-checked')).toBe('false')
    expect(screen.getByText('₹99/month')).toBeTruthy()
    expect(sw().disabled).toBe(false)
  })

  it('shows the price in the currency it is charged in, and keeps it after a change that names none', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => state({ lineStatus: 'active', active: true }) })))
    const onChange = vi.fn()
    const price = { amount: 1.5, currency: 'USD', text: '$1.50' }
    render(<MultilingualCard siteId="s1" tenantSlug="ecom" languages="Hindi and Tamil" initial={{ ...state({}), price }} onChange={onChange} />)
    expect(screen.getByText('$1.50/month')).toBeTruthy()
    fireEvent.click(sw())
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ lineStatus: 'active', price })))
    expect(screen.getByText('$1.50/month')).toBeTruthy()
    expect(screen.queryByText(/₹/)).toBeNull()
  })

  it('names the languages visitors can pick', () => {
    render(<MultilingualCard siteId="s1" tenantSlug="ecom" languages="Hindi and Tamil" initial={state({})} />)
    expect(screen.getByText(/the whole page is translated, your own words too: Hindi and Tamil\.$/)).toBeTruthy()
  })

  it('shows no dead switch before a monthly payment runs, and says when it can be added', () => {
    render(<MultilingualCard siteId="s1" tenantSlug="ecom" languages="Hindi and Tamil" initial={state({ canAdd: false })} />)
    expect(screen.queryByRole('switch')).toBeNull()
    expect(screen.getByText('It can be added once your site’s monthly payment runs.')).toBeTruthy()
  })

  it("leads to the page's payment step while the site waits for it", () => {
    render(<MultilingualCard siteId="s1" tenantSlug="ecom" languages="Hindi and Tamil" initial={state({ canAdd: false })} lead={{ label: 'Pay to keep your site live', href: '#next-step' }} />)
    expect(screen.queryByRole('switch')).toBeNull()
    expect(screen.getByText('Add it when you pay for your site: tick it in the step above.')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Pay to keep your site live' }).getAttribute('href')).toBe('#next-step')
  })

  it("taken along in the site's free days, it says when it starts", () => {
    render(<MultilingualCard siteId="s1" tenantSlug="ecom" languages="Hindi and Tamil" initial={state({ lineStatus: 'trial', canAdd: false })} startsOn="2026-11-30T00:00:00Z" />)
    expect(sw().getAttribute('aria-checked')).toBe('true')
    expect(screen.getByText('Starts on 30 Nov 2026, with your first payment.')).toBeTruthy()
  })

  it('is on while the line is active', () => {
    render(<MultilingualCard siteId="s1" tenantSlug="ecom" languages="Hindi and Tamil" initial={state({ lineStatus: 'active', active: true })} />)
    expect(sw().getAttribute('aria-checked')).toBe('true')
  })

  it('links to finish the payment of a line waiting for it', () => {
    render(<MultilingualCard siteId="s1" tenantSlug="ecom" languages="Hindi and Tamil" initial={state({ lineStatus: 'awaiting_payment', checkoutUrl: 'https://rzp.io/x' })} />)
    expect(screen.getByRole('link', { name: 'Finish paying' }).getAttribute('href')).toBe('https://rzp.io/x')
  })

  it('says what its coupon gives back while it is on the bill', () => {
    render(<MultilingualCard siteId="s1" tenantSlug="ecom" languages="Hindi and Tamil" initial={state({ lineStatus: 'active', active: true, coupon: { code: 'ML', freeUntil: null, monthsLeft: 2 } })} />)
    expect(screen.getByText('Free with coupon ML for your next 2 charges')).toBeTruthy()
  })

  it('turned off in the free days, it goes off at once and says nothing was charged', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => state({ lineStatus: null }) })))
    const onChange = vi.fn()
    render(<MultilingualCard siteId="s1" tenantSlug="ecom" languages="Hindi and Tamil" initial={state({ lineStatus: 'trial' })} startsOn="2026-11-30T00:00:00Z" onChange={onChange} />)
    fireEvent.click(sw())
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ lineStatus: null })))
    expect(ui.confirm.mock.calls.at(-1)![0].message).toBe('The language footer and translation go off now, and your site shows in a single language. Nothing has been charged for them.')
    expect(ui.showToast).toHaveBeenLastCalledWith('More languages are off. Nothing was charged for them.', 'success')
    expect(sw().getAttribute('aria-checked')).toBe('false')
  })

  it('turned off once paid, it runs to the end of the paid month', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => state({ lineStatus: 'ending', endsAt: '2026-12-31T00:00:00Z', active: true }) })))
    render(<MultilingualCard siteId="s1" tenantSlug="ecom" languages="Hindi and Tamil" initial={state({ lineStatus: 'active', active: true })} />)
    fireEvent.click(sw())
    expect(await screen.findByText('Ends on 31 Dec 2026. Until then the footer and translation stay on.')).toBeTruthy()
    expect(ui.confirm.mock.calls.at(-1)![0].message).toBe('The language footer and translation stay until the end of the paid month, then your site shows in a single language.')
    expect(ui.showToast).toHaveBeenLastCalledWith('More languages end with this billing month.', 'success')
  })

  it('says nothing of a coupon without one', () => {
    render(<MultilingualCard siteId="s1" tenantSlug="ecom" languages="Hindi and Tamil" initial={state({ lineStatus: 'active', active: true })} />)
    expect(screen.queryByText(/coupon/i)).toBeNull()
  })
})
