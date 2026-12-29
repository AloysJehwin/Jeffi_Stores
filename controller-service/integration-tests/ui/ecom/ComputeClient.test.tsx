import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

const refresh = vi.fn<(...a: any[]) => any>()
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }), useSearchParams: () => new URLSearchParams() }))

const computeTotal = vi.hoisted(() => ({ value: null as number | null }))
const bigger = (spec: any) => ({ ...spec, services: { ...spec.services, storefront: { ...spec.services.storefront, size: 'L' } } })
const seen = vi.hoisted(() => ({ coupon: null as any }))
const answer = { plan: { code: 'HALF', offPaise: 120000, months: 2, firstPaise: null, thenPaise: 240000, interval: 'monthly', cyclePaise: 240000, backPaise: 120000 }, addons: [], prepaidUntil: '2027-04-01T06:00:00Z' }
vi.mock('@controller/app/(ecom)/ecom/_compute/ComputeConfigurator', () => ({
  ComputeConfigurator: (p: any) => (
    <div data-testid="configurator" ref={() => void (seen.coupon = p.coupon)}>
      <button type="button" onClick={() => p.coupon?.onCoupon(answer)}>
        Answer coupon
      </button>
      <button type="button" onClick={() => p.onChange({ spec: bigger(p.current), valid: true, ...(computeTotal.value ? { total: { total: computeTotal.value } } : {}) })}>
        Pick bigger servers
      </button>
      <button type="button" onClick={() => p.onChange({ spec: bigger(p.current), valid: false })}>
        Pick invalid servers
      </button>
      <button type="button" onClick={() => p.onPlanChange('pro')}>
        Pick Pro plan
      </button>
    </div>
  ),
}))

import { presetSpec } from '@/lib/compute/presets'
import { StoreRegionProvider } from '@controller/components/ecom/StoreRegion'
import ComputeClient from '@controller/app/(ecom)/ecom/dashboard/compute/ComputeClient'

const original = window.location
afterEach(() => {
  computeTotal.value = null
  Object.defineProperty(window, 'location', { value: original, writable: true })
})

const props = (over: Record<string, unknown> = {}) =>
  ({
    tenantId: 't1',
    planSlug: 'basic',
    billingInterval: 'monthly',
    current: presetSpec('basic'),
    change: null,
    priceInrMonth: 1180,
    paymentRequired: true,
    paused: false,
    plans: [{ slug: 'basic', name: 'Basic' }, { slug: 'pro', name: 'Pro' }],
    featureMatrix: { basic: ['store'], pro: ['store', 'forms'] },
    comparisonRows: [{ group: 'Apps', label: 'Forms builder', scopeKey: 'forms' }, { group: 'Apps', label: 'Store', scopeKey: 'store' }],
    yearlyMonths: 10,
    ...over,
  }) as any
// The first card area in a file reads the saved layouts once: leave that call out.
const sent = (f: any) => f.mock.calls.filter((c: any[]) => !String(c[0]).includes('/layouts'))

describe('ComputeClient', () => {
  it('shows what is running now: plan, billing and the monthly cost with GST', () => {
    render(<ComputeClient {...props()} />)
    expect(screen.getByText('Running now')).toBeInTheDocument()
    expect(screen.getByText('Basic', { selector: 'span, div' })).toBeInTheDocument()
    expect(screen.getByText('₹1,180/month incl. GST')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Apply change' })).toBeDisabled()
  })

  it('adds the yearly cost for yearly billing', () => {
    render(<ComputeClient {...props({ billingInterval: 'yearly' })} />)
    expect(screen.getByText('₹1,180/month incl. GST (₹11,800/year)')).toBeInTheDocument()
  })

  it('shows a store abroad the same cost without a word on GST', () => {
    const abroad = (over = {}) => (
      <StoreRegionProvider country="DE" currency="EUR">
        <ComputeClient {...props(over)} />
      </StoreRegionProvider>
    )
    const { container, unmount } = render(abroad())
    expect(screen.getByText('₹1,180/month')).toBeInTheDocument()
    expect(container.textContent).not.toMatch(/GST/)
    unmount()
    render(abroad({ billingInterval: 'yearly' }))
    expect(screen.getByText('₹1,180/month (₹11,800/year)')).toBeInTheDocument()
  })

  it('puts the new price in dollars beside the rupees abroad only', () => {
    computeTotal.value = 2200
    const { unmount } = render(
      <StoreRegionProvider country="DE" currency="EUR">
        <ComputeClient {...props({ usdRate: 88 })} />
      </StoreRegionProvider>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Pick bigger servers' }))
    expect(screen.getByText(/per month · ≈ \$25/)).toBeInTheDocument()
    unmount()
    render(<ComputeClient {...props()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Pick bigger servers' }))
    expect(screen.queryByText(/≈/)).toBeNull()
  })

  it("prices everything in the store's own currency when its bill is in it, never beside rupees", () => {
    // Made-up euro version: 0.0108 a rupee, prices rounded up to the cent; the running plan bills €12.99.
    const own = { rule: { country: 'DE', currency: 'EUR', rate: 0.0108, rateAsOf: '2026-12-01', factor: 1, rounding: 'cents', planPrices: {} }, priceMinor: 1299 }
    computeTotal.value = 2360
    const view = (over = {}) => (
      <StoreRegionProvider country="DE" currency="EUR">
        <ComputeClient {...props({ usdRate: 88, own, ...over })} />
      </StoreRegionProvider>
    )
    const { container, unmount } = render(view())
    expect(screen.getByText('€12.99/month')).toBeInTheDocument()
    // ₹2,360 → €25.488 → €25.49 a month, €12.50 more than now; no dollar guide.
    fireEvent.click(screen.getByRole('button', { name: 'Pick bigger servers' }))
    expect(screen.getByText('€25.49')).toBeInTheDocument()
    expect(screen.getByText(/€12\.50/)).toBeInTheDocument()
    expect(screen.queryByText(/≈/)).toBeNull()
    expect(container.textContent).not.toMatch(/₹/)
    unmount()
    render(view({ billingInterval: 'yearly' }))
    expect(screen.getByText('€12.99/month (€129.90/year)')).toBeInTheDocument()
  })

  it('shows a failed change with its error', () => {
    render(<ComputeClient {...props({ change: { desired: presetSpec('basic'), status: 'failed', error: 'quota exceeded', applyMode: 'window' } })} />)
    expect(screen.getByText(/Could not be applied/)).toHaveTextContent('(quota exceeded)')
  })

  it('locks the form while the store is paused or a change is applying', () => {
    const { unmount } = render(<ComputeClient {...props({ paused: true })} />)
    expect(screen.getByText(/Your store is paused/)).toBeInTheDocument()
    expect(screen.queryByTestId('configurator')).toBeNull()
    unmount()
    render(<ComputeClient {...props({ change: { desired: presetSpec('basic'), status: 'applying', error: null, applyMode: 'window' } })} />)
    expect(screen.getByText(/A change is being applied/)).toBeInTheDocument()
  })

  it('previews a server resize and applies it as a compute change', async () => {
    const f = vi.fn<(...a: any[]) => any>().mockResolvedValue({ ok: true, json: async () => ({}) })
    vi.stubGlobal('fetch', f)
    render(<ComputeClient {...props()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Pick bigger servers' }))
    expect(screen.getByText('What changes')).toBeInTheDocument()
    expect(screen.getByText(/Services restart one copy at a time/)).toBeInTheDocument()
    expect(screen.getByText(/Plan changes are billed on your subscription/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Apply change' }))
    await vi.waitFor(() => expect(refresh).toHaveBeenCalled())
    const [url, init] = sent(f)[0]
    expect(url).toBe('/api/ecom/compute')
    expect(init.method).toBe('PUT')
    expect(JSON.parse(init.body)).toMatchObject({ tenantId: 't1', applyMode: 'window' })
  })

  it('keeps Apply disabled when the chosen servers are invalid', () => {
    render(<ComputeClient {...props()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Pick invalid servers' }))
    expect(screen.getByRole('button', { name: 'Apply change' })).toBeDisabled()
  })

  it('shows gained features and the plan arrow on a plan change, and applies through the plan endpoint', async () => {
    const f = vi.fn<(...a: any[]) => any>().mockResolvedValue({ ok: true, json: async () => ({}) })
    vi.stubGlobal('fetch', f)
    render(<ComputeClient {...props({ paymentRequired: false })} />)
    fireEvent.click(screen.getByRole('button', { name: 'Pick bigger servers' }))
    fireEvent.click(screen.getByRole('button', { name: 'Pick Pro plan' }))
    expect(screen.getByText('Gained')).toBeInTheDocument()
    expect(screen.getByText('Forms builder')).toBeInTheDocument()
    expect(screen.getByText(/Plan changes apply now/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Apply change' }))
    await vi.waitFor(() => expect(sent(f)).not.toHaveLength(0))
    expect(sent(f)[0][0]).toBe('/api/ecom/plan')
    expect(sent(f)[0][1].method).toBe('POST')
    expect(JSON.parse(sent(f)[0][1].body)).toMatchObject({ planSlug: 'pro', billingInterval: 'monthly' })
  })

  it('switching to yearly billing shows the billing arrow and goes through the plan endpoint', async () => {
    const f = vi.fn<(...a: any[]) => any>().mockResolvedValue({ ok: true, json: async () => ({}) })
    vi.stubGlobal('fetch', f)
    render(<ComputeClient {...props()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Pick bigger servers' }))
    fireEvent.click(screen.getByRole('tab', { name: /Yearly/ }))
    expect(screen.getByText(/Billing:/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Apply change' }))
    await vi.waitFor(() => expect(sent(f)).not.toHaveLength(0))
    expect(JSON.parse(sent(f)[0][1].body)).toMatchObject({ billingInterval: 'yearly' })
  })

  it('sends the owner to the checkout when the plan change returns one', async () => {
    const loc = { href: '' }
    Object.defineProperty(window, 'location', { value: loc, writable: true })
    vi.stubGlobal('fetch', vi.fn<(...a: any[]) => any>().mockResolvedValue({ ok: true, json: async () => ({ checkoutUrl: 'https://rzp.io/upgrade' }) }))
    render(<ComputeClient {...props()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Pick bigger servers' }))
    fireEvent.click(screen.getByRole('button', { name: 'Pick Pro plan' }))
    fireEvent.click(screen.getByRole('button', { name: 'Apply change' }))
    await vi.waitFor(() => expect(loc.href).toBe('https://rzp.io/upgrade'))
    expect(refresh).not.toHaveBeenCalled()
  })

  it('shows the API error when the change cannot be saved', async () => {
    vi.stubGlobal('fetch', vi.fn<(...a: any[]) => any>().mockResolvedValue({ ok: false, json: async () => ({ error: 'Plan locked' }) }))
    render(<ComputeClient {...props()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Pick bigger servers' }))
    fireEvent.click(screen.getByRole('button', { name: 'Apply change' }))
    expect(await screen.findByText('Plan locked')).toBeInTheDocument()
    expect(refresh).not.toHaveBeenCalled()
  })

  it('shows what the plan coupon gives back at the new price and the prepaid months, for this store', () => {
    vi.stubGlobal('fetch', vi.fn<(...a: any[]) => any>().mockResolvedValue({ ok: true, json: async () => ({}) }))
    computeTotal.value = 2400
    render(<ComputeClient {...props()} />)
    expect(seen.coupon).toMatchObject({ interval: 'monthly', tenantId: 't1' })
    fireEvent.click(screen.getByRole('button', { name: 'Pick bigger servers' }))
    expect(screen.queryByText(/with coupon|Coupon HALF/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Answer coupon' }))
    expect(screen.getByText('Coupon HALF: ₹1,200 back after each of your next 2 charges')).toBeInTheDocument()
    expect(screen.getByText(/^Your coupon months are paid until .*2027\./)).toBeInTheDocument()
  })
})
