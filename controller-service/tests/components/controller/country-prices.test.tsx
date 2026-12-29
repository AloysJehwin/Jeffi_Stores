import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }))
vi.mock('@/components/admin/kit/toast', () => ({ useActionToast: () => toast }))
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => async () => true }))
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => true, useHasScope: () => true }))

import { PLATFORM_PROVIDERS } from '@jeffi/pricing'
import CountryPricesClient, { type CountryPricesView, type Version } from '@controller/app/(controller)/controller/pricing/CountryPricesClient'
import CountryDraftDialog from '@controller/app/(controller)/controller/pricing/CountryDraftDialog'

const SEEN = '2026-12-29T08:00:00.000Z'
const version = (o: Partial<Version> & Pick<Version, 'id' | 'country' | 'currency' | 'rate'>): Version => ({
  rateAsOf: '2026-12-28', factor: 1, rounding: 'whole', planPrices: {}, rateSource: null, note: null, createdAt: '2026-12-29T08:00:00Z', updatedAt: SEEN, confirmedAt: null, confirmedBy: null, ...o,
})
const plans = [{ slug: 'grow', name: 'Grow', sizes: [{ size: 'small', monthInr: 3076.95 }, { size: 'medium', monthInr: 4700.66 }] }]
const items = [{ id: 'showcase_site', inr: 200, monthly: true }, { id: 'showcase_picture', inr: 20, monthly: false }]
const view: CountryPricesView = {
  enabled: false,
  billed: ['INR'],
  canDecide: true,
  lut: null,
  lutYear: '2026-27',
  providers: [...PLATFORM_PROVIDERS],
  countries: ['US', 'DE', 'MY'],
  proposal: { asOf: '2026-12-28', sets: [{ country: 'MY', currency: 'MYR', rate: 0.044572, factor: 1, rounding: 'whole', itemPrices: { showcase_site: 9 } }] },
  sets: [
    version({ id: 'de-draft', country: 'DE', currency: 'EUR', rate: 0.010017, rateAsOf: '2026-11-02' }),
    version({ id: 'us-live', country: 'US', currency: 'USD', rate: 0.010695, confirmedAt: '2026-12-29T09:00:00Z', confirmedBy: 'founder@example.test' }),
    version({ id: 'us-old', country: 'US', currency: 'USD', rate: 0.0112, confirmedAt: '2026-11-01T09:00:00Z', confirmedBy: 'founder@example.test' }),
  ],
  stores: { 'us-live': 2, 'us-old': 1 },
  plans,
  items,
}

let calls: { url: string; method: string; body: unknown }[] = []
beforeEach(() => {
  calls = []
  vi.clearAllMocks()
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    calls.push({ url, method: init.method ?? 'GET', body: init.body ? JSON.parse(String(init.body)) : null })
    const data = url.endsWith('/proposal') ? { made: 1 } : url.endsWith('/country-prices') && (init.method ?? 'GET') === 'GET' ? view : { ok: true }
    return { ok: true, status: 200, json: async () => data } as Response
  }))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const shown = async () => {
  render(<CountryPricesClient />)
  await screen.findByText('United States')
}

describe('CountryPricesClient', () => {
  it('lists each country with the prices in force, its draft and who would charge it, while charging abroad is off', async () => {
    await shown()
    const text = document.body.textContent!
    expect(text).toContain('USD 0.010695 per rupee of')
    expect(text).toContain('2 stores')
    expect(text).toContain('EUR 0.010017 per rupee of')
    expect(text).toContain('Rate older than two weeks')
    expect(screen.getByText('Malaysia')).toBeTruthy()
    expect(text).toContain('Rupees, as today')
    expect(text).toContain('Razorpay (international cards)')
    expect(text).toContain('Charging abroad in own currency: off')
    expect(text).toContain('Billing charges: INR')
    expect(text).toContain('its stores see and pay rupees')
  })

  it('drafts the proposal for the countries with nothing yet, then reloads', async () => {
    await shown()
    fireEvent.click(screen.getByRole('button', { name: /Draft the proposal/ }))
    await waitFor(() => expect(calls.some(c => c.url.endsWith('/proposal') && c.method === 'POST')).toBe(true))
    await waitFor(() => expect(calls.filter(c => c.method === 'GET')).toHaveLength(2))
    expect(toast.success).toHaveBeenCalledWith('One draft made')
  })

  it('offers confirming a draft to the founder only', async () => {
    vi.mocked(fetch).mockImplementation(async (url: string | URL | Request, init: RequestInit = {}) => {
      const data = String(url).endsWith('/country-prices') && (init.method ?? 'GET') === 'GET' ? { ...view, canDecide: false } : { ok: true }
      return { ok: true, status: 200, json: async () => data } as Response
    })
    await shown()
    expect(screen.queryAllByRole('button', { name: 'Confirm' })).toEqual([])
    expect(document.body.textContent).toContain('Only the founder can change this.')
  })

  it('confirms a draft only with the country code typed, naming the draft as shown', async () => {
    await shown()
    fireEvent.click(screen.getAllByRole('button', { name: 'Confirm' })[0])
    const input = await screen.findByPlaceholderText('DE')
    expect(document.body.textContent).toContain('Type DE to confirm')
    fireEvent.change(input, { target: { value: 'de' } })
    fireEvent.click(screen.getAllByRole('button', { name: 'Confirm' }).at(-1)!)
    await waitFor(() => expect(calls.find(c => c.url.endsWith('/de-draft/confirm'))).toMatchObject({ method: 'POST', body: { confirm: 'de', updatedAt: SEEN } }))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Prices for Germany confirmed'))
  })

  it('shows the founder the rate, the factor, the own prices and one price a month before confirming', async () => {
    const own = version({ id: 'de-draft', country: 'DE', currency: 'EUR', rate: 0.010017, factor: 1.1, planPrices: { grow: { medium: 49 } }, itemPrices: { showcase_site: 3 } })
    vi.mocked(fetch).mockImplementation(async (url: string | URL | Request, init: RequestInit = {}) => {
      const data = String(url).endsWith('/country-prices') && (init.method ?? 'GET') === 'GET' ? { ...view, sets: [own, ...view.sets.slice(1)] } : { ok: true }
      return { ok: true, status: 200, json: async () => data } as Response
    })
    await shown()
    fireEvent.click(screen.getAllByRole('button', { name: 'Confirm' })[0])
    await screen.findByPlaceholderText('DE')
    const text = screen.getByRole('dialog').textContent!
    expect(text).toMatch(/EUR 0\.010017 per rupee of .+, ×1\.1/)
    expect(text).toContain('Own prices: Grow · medium €49, Showcase site, a month €3')
    // Grow small has no own price: ₹3,076.95 × 0.010017 × 1.1, whole euros.
    expect(text).toContain('For example Grow · small: ₹3,076.95 a month in India, €34 here.')
  })

  it('reads the prices again when the draft was saved meanwhile', async () => {
    vi.mocked(fetch).mockImplementation(async (url: string | URL | Request, init: RequestInit = {}) => {
      calls.push({ url: String(url), method: init.method ?? 'GET', body: init.body ? JSON.parse(String(init.body)) : null })
      if (String(url).endsWith('/confirm')) return { ok: false, status: 409, json: async () => ({ ok: false, error: 'changed' }) } as Response
      return { ok: true, status: 200, json: async () => view } as Response
    })
    await shown()
    fireEvent.click(screen.getAllByRole('button', { name: 'Confirm' })[0])
    fireEvent.change(await screen.findByPlaceholderText('DE'), { target: { value: 'DE' } })
    fireEvent.click(screen.getAllByRole('button', { name: 'Confirm' }).at(-1)!)
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('This draft was changed meanwhile. Please read it again.'))
    await waitFor(() => expect(calls.filter(c => c.method === 'GET')).toHaveLength(2))
    expect(toast.success).not.toHaveBeenCalled()
  })

  it('throws a draft away and shows the earlier prices of a country', async () => {
    await shown()
    fireEvent.click(screen.getByRole('button', { name: /Throw away the draft/ }))
    await waitFor(() => expect(calls.find(c => c.url.endsWith('/de-draft'))).toMatchObject({ method: 'DELETE' }))
    fireEvent.click(screen.getByRole('button', { name: /Earlier prices/ }))
    const history = await screen.findByTestId('cp-history')
    expect(history.textContent).toContain('USD 0.0112 per rupee of')
    expect(history.textContent).toContain('one store')
  })

  it('shows a card per country on a phone: the name on top, the prices labelled, the actions last', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('max-width'), media: q, addEventListener() {}, removeEventListener() {} }))
    await shown()
    expect(document.querySelector('table')).toBeNull()
    const cards = Array.from(document.querySelectorAll<HTMLElement>('[data-list-card]'))
    expect(cards.map(c => c.firstElementChild!.textContent).sort()).toEqual(['Germany', 'Malaysia', 'United States'])
    const germany = cards.find(c => c.firstElementChild!.textContent === 'Germany')!
    expect(Array.from(germany.querySelectorAll('dt')).map(d => d.textContent)).toEqual(['In force', 'Draft', 'Charged by'])
    expect(germany.querySelector('dl')!.nextElementSibling!.querySelector('button[aria-label="Confirm"]')).toBeTruthy()
  })
})

describe('CountryDraftDialog', () => {
  const start = { country: 'US', currency: 'USD', rate: 0.010695, rateAsOf: '2026-12-28', factor: 1, rounding: 'whole' as const, planPrices: {}, rateSource: null, note: null }

  it("shows each plan's price a month as computed, takes own prices and saves the draft", async () => {
    const onSaved = vi.fn()
    render(<CountryDraftDialog start={start} plans={plans} onClose={() => {}} onSaved={onSaved} />)
    const small = await screen.findByTestId('cp-row-grow:small')
    expect(small.textContent).toContain('3,076.95')
    expect(small.textContent).toMatch(/\$33\b/)
    fireEvent.change(screen.getByLabelText('Factor'), { target: { value: '1.1' } })
    expect(screen.getByTestId('cp-row-grow:small').textContent).toMatch(/\$37\b/)
    fireEvent.change(screen.getByLabelText('Own price for Grow · medium'), { target: { value: '49' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save the draft' }))
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(calls[0]).toMatchObject({
      url: '/api/admin/ecom/country-prices',
      method: 'PUT',
      body: { country: 'US', currency: 'USD', rate: 0.010695, rateAsOf: '2026-12-28', factor: 1.1, rounding: 'whole', planPrices: { grow: { medium: 49 } }, rateSource: null, note: null, updatedAt: null },
    })
    expect(toast.success).toHaveBeenCalledWith('Draft saved')
  })

  it('names the draft it started from, and hands one saved meanwhile back to be read again', async () => {
    vi.mocked(fetch).mockImplementation(async (url: string | URL | Request, init: RequestInit = {}) => {
      calls.push({ url: String(url), method: init.method ?? 'GET', body: init.body ? JSON.parse(String(init.body)) : null })
      return { ok: false, status: 409, json: async () => ({ ok: false, error: 'changed' }) } as Response
    })
    const onSaved = vi.fn()
    const onChanged = vi.fn()
    render(<CountryDraftDialog start={{ ...start, updatedAt: SEEN }} plans={plans} onClose={() => {}} onSaved={onSaved} onChanged={onChanged} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Save the draft' }))
    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    expect(calls[0].body).toMatchObject({ updatedAt: SEEN })
    expect(onSaved).not.toHaveBeenCalled()
  })

  it('says when the rate stands the wrong way round', async () => {
    vi.mocked(fetch).mockImplementation(async () => ({ ok: false, status: 400, json: async () => ({ ok: false, error: 'rateInverted' }) }) as Response)
    render(<CountryDraftDialog start={{ ...start, rate: 93.5 }} plans={plans} onClose={() => {}} onSaved={() => {}} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Save the draft' }))
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toBe('This rate stands the wrong way round: give how much of the currency one rupee buys, not rupees for one unit.')
    )
  })

  it("shows each Showcase item's computed price, starts from the own ones and saves the changed ones", async () => {
    const onSaved = vi.fn()
    render(<CountryDraftDialog start={{ ...start, itemPrices: { showcase_site: 3 } }} plans={plans} items={items} onClose={() => {}} onSaved={onSaved} />)
    const site = await screen.findByTestId('cp-item-showcase_site')
    expect(site.textContent).toContain('200')
    expect(site.textContent).toMatch(/\$3\b/)
    expect((screen.getByLabelText('Own price for Showcase site, a month') as HTMLInputElement).value).toBe('3')
    expect(screen.getByTestId('cp-item-showcase_picture').textContent).toContain('$0.21')
    const picture = screen.getByLabelText('Own price for A picture made by AI') as HTMLInputElement
    expect(picture.inputMode).toBe('decimal')
    fireEvent.change(picture, { target: { value: '0.25' } })
    expect(screen.getByTestId('cp-item-showcase_picture').innerHTML).toContain('line-through')
    fireEvent.click(screen.getByRole('button', { name: 'Save the draft' }))
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(calls[0].body).toMatchObject({ itemPrices: { showcase_site: 3, showcase_picture: 0.25 } })
  })

  it('stacks a price on a phone: name and own price on one line, India and the computed price under them', async () => {
    render(<CountryDraftDialog start={start} plans={plans} items={items} onClose={() => {}} onSaved={() => {}} />)
    const row = await screen.findByTestId('cp-row-grow:small')
    expect(row.className).toContain('grid-cols-[minmax(0,1fr)_6rem]')
    const [name, values, own] = Array.from(row.children) as HTMLElement[]
    expect(name.textContent).toBe('Grow · small')
    expect(values.className).toContain('row-start-2')
    expect(values.className).toContain('md:contents')
    expect(values.textContent).toMatch(/^India .*Computed /)
    expect(own.className).toContain('row-start-1')
    expect(own.querySelector('input')).toBeTruthy()
    const heads = Array.from(document.querySelectorAll('[aria-hidden="true"].max-md\\:hidden'))
    expect(heads.map(h => h.textContent)).toEqual(['PlanIndiaComputedOwn price', 'ItemIndiaComputedOwn price'])
    expect((screen.getByLabelText('Currency') as HTMLInputElement).getAttribute('autocapitalize')).toBe('characters')
  })

  it('says what is wrong and keeps a draft that breaks the rules from being saved', async () => {
    render(<CountryDraftDialog start={start} plans={plans} onClose={() => {}} onSaved={() => {}} />)
    fireEvent.change(await screen.findByLabelText('Factor'), { target: { value: '9' } })
    expect(screen.getByRole('alert').textContent).toBe('The factor must be between 0.5 and 5.')
    expect((screen.getByRole('button', { name: 'Save the draft' }) as HTMLButtonElement).disabled).toBe(true)
    expect(calls).toEqual([])
  })
})
