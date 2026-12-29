import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { ToastProvider } from '@/contexts/ToastContext'

const confirm = vi.fn<(...a: any[]) => any>()
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => confirm }))

import ShowcaseClient from '@controller/app/(ecom)/ecom/dashboard/showcase/[siteId]/ShowcaseClient'

const original = window.location
afterEach(() => {
  Object.defineProperty(window, 'location', { value: original, writable: true })
  localStorage.clear()
})

const site = (over: Record<string, unknown> = {}) =>
  ({
    id: 's1', slug: 'acme', name: 'Acme Studio', status: 'live', pauseReason: null, host: 'acme.jeffi.site', url: 'https://acme.jeffi.site', previewUrl: 'https://acme.jeffi.site/?p=1',
    hasPage: true, publishedAt: '2026-11-01T00:00:00Z', paidUntil: '2026-12-15T00:00:00Z', renew: true, lastChargeError: null, unreadLeads: 0, subscriptionStatus: 'active',
    autopay: true, checkoutUrl: null, endsAt: null, graceUntil: null, lineStatus: 'active', free: false, lapsed: false, priceInr: 200, monthlyInr: 200, trialEndsAt: null, ...over,
  }) as any
const trial = { lineStatus: 'trial', free: true, autopay: false, trialEndsAt: '2026-11-30T00:00:00Z' }
const plans = [{ slug: 'pro', name: 'Pro', price: 3188, currency: 'INR' }, { slug: 'basic', name: 'Basic', price: 2081, currency: 'INR' }]
const view = (s: any, p: any = null, more: Record<string, unknown> = {}) =>
  render(
    <ToastProvider>
      <ShowcaseClient initial={s} tenantSlug="acme ws" plans={p} {...more} />
    </ToastProvider>,
  )
const mockFetch = (ok: boolean, body: any) => {
  const f = vi.fn<(...a: any[]) => any>().mockResolvedValue({ ok, json: async () => body })
  vi.stubGlobal('fetch', f)
  return f
}
// The first card area in a file reads the saved layouts once: leave that call out.
const sent = (f: any) => f.mock.calls.filter((c: any[]) => !String(c[0]).includes('/layouts'))
const body = (f: any) => JSON.parse(sent(f)[0][1].body)
const action = (f: any) => body(f).action
const heading = (name: string) => screen.getByRole('heading', { name })

describe('ShowcaseClient', () => {
  it('a live paid site shows its status, its one next step, its price and navigation', () => {
    view(site())
    expect(screen.getByRole('heading', { level: 1, name: 'Acme Studio' })).toBeInTheDocument()
    expect(screen.getByText('Live · Paid until 15 Dec 2026')).toBeInTheDocument()
    expect(heading('Your site is live')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Share your site' })).toBeInTheDocument()
    expect(screen.getAllByText('acme.jeffi.site').length).toBeGreaterThan(0)
    expect(screen.getByText('₹200/month on your subscription')).toBeInTheDocument()
    expect(screen.getByText('Autopay').nextSibling).toHaveTextContent('On')
    expect(screen.getByRole('link', { name: /Analytics/ })).toHaveAttribute('href', '/dashboard/showcase/s1/analytics?tenant=acme%20ws')
    expect(screen.getByRole('link', { name: /Domain/ })).toHaveAttribute('href', '/dashboard/showcase/s1/domain?tenant=acme%20ws')
    expect(screen.getByText(/Online since/)).toBeInTheDocument()
  })

  it('the big preview opens the live site in a new tab, by name for keyboards and screen readers', () => {
    view(site())
    const open = screen.getByRole('link', { name: 'Open Acme Studio in a new tab' })
    expect(open).toHaveAttribute('href', 'https://acme.jeffi.site/?p=1')
    expect(open).toHaveAttribute('target', '_blank')
    expect(open.getAttribute('rel')).toContain('noopener')
  })

  it('copies the site address', async () => {
    const writeText = vi.fn<(...a: any[]) => any>().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    view(site())
    fireEvent.click(screen.getByRole('button', { name: 'Copy the site address' }))
    expect(writeText).toHaveBeenCalledWith('https://acme.jeffi.site')
    expect(await screen.findByText('Copied')).toBeInTheDocument()
  })

  it('counts unread enquiries', () => {
    view(site({ unreadLeads: 2 }))
    expect(screen.getByText("2 new enquiries from your site's contact form.")).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open enquiries' })).toHaveAttribute('href', '/dashboard/showcase/s1/leads?tenant=acme%20ws')
  })

  it('a draft without a page asks to finish it, and hides payment and analytics', () => {
    view(site({ status: 'draft', hasPage: false, publishedAt: null }))
    expect(heading('Your site isn’t finished yet')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Finish your site' })).toHaveAttribute('href', '/onboard/showcase?site=s1')
    expect(screen.queryByText('Payment')).toBeNull()
    expect(screen.queryByRole('link', { name: /Analytics/ })).toBeNull()
    expect(screen.queryByRole('link', { name: /in a new tab/ })).toBeNull()
  })

  it('makes a finished draft live, with the free days and the price said in the step', async () => {
    const f = mockFetch(true, site())
    view(site({ status: 'draft', publishedAt: null }))
    expect(heading('Your site is ready')).toBeInTheDocument()
    expect(screen.getByText('Make it live so customers can find it: free for 7 days, then ₹200/month.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Make your site live' }))
    expect(await screen.findByRole('heading', { name: 'Your site is live' })).toBeInTheDocument()
    expect(sent(f)[0][0]).toBe('/api/ecom/showcase/s1/hosting?tenant=acme%20ws')
    expect(body(f)).toEqual({ action: 'publish' })
    expect(await screen.findByText(/Online since/)).toBeInTheDocument()
  })

  it('a draft made live offers the languages on its payment at once, without a reload', async () => {
    mockFetch(true, site(trial))
    view(site({ status: 'draft', publishedAt: null }), null, { multilingual: { priceInr: 99, lineStatus: null, endsAt: null, checkoutUrl: null, active: false, canAdd: false } })
    expect(screen.queryByText('Show your site in more languages')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Make your site live' }))
    expect(await screen.findByRole('checkbox', { name: /^Also show it in more languages/ })).toBeInTheDocument()
    expect(screen.getByText('Show your site in more languages')).toBeInTheDocument()
  })

  it('pauses a live site', async () => {
    const f = mockFetch(true, site({ status: 'paused', pauseReason: 'owner' }))
    view(site())
    fireEvent.click(screen.getByRole('button', { name: /Pause site/ }))
    expect(await screen.findByRole('heading', { name: 'Your site is paused' })).toBeInTheDocument()
    expect(action(f)).toBe('pause')
    expect(await screen.findByRole('button', { name: /Go live again/ })).toBeInTheDocument()
  })

  it('a site paused by the owner can go live again', async () => {
    const f = mockFetch(true, site())
    view(site({ status: 'paused', pauseReason: 'owner' }))
    expect(screen.getByText(/^Paused: visitors see a short note/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Go live again/ }))
    expect(await screen.findByText('Your site is live again')).toBeInTheDocument()
    expect(action(f)).toBe('resume')
  })

  it('a site in its free days asks to pay with the price beside, and a payment-required answer sends the owner to Razorpay', async () => {
    const loc = { href: '' }
    Object.defineProperty(window, 'location', { value: loc, writable: true })
    const f = mockFetch(false, { checkoutUrl: 'https://rzp.io/auto' })
    view(site(trial))
    expect(heading('Your site is live, free until 30 Nov 2026')).toBeInTheDocument()
    expect(screen.getByText('Set up the payment now and it stays live after that. Nothing is charged until 30 Nov 2026.')).toBeInTheDocument()
    expect(screen.getByText('₹200/month')).toBeInTheDocument()
    expect(screen.queryByRole('checkbox')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Pay to keep your site live' }))
    expect(await screen.findByText('Opening Razorpay to finish your payment…')).toBeInTheDocument()
    expect(body(f)).toEqual({ action: 'autopay' })
    expect(loc.href).toBe('https://rzp.io/auto')
  })

  it('offers more languages unticked on that payment; ticking adds its price and sends it along', async () => {
    const f = mockFetch(true, site({ ...trial, autopay: true }))
    view(site(trial), null, { multilingual: { priceInr: 99, lineStatus: null, endsAt: null, checkoutUrl: null, active: false, canAdd: false } })
    const box = screen.getByRole('checkbox', { name: /^Also show it in more languages \(\+₹99\/month\)/ }) as HTMLInputElement
    expect(box.checked).toBe(false)
    expect(screen.getByText('Add it when you pay for your site: tick it in the step above.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Pay to keep your site live' })).toHaveAttribute('href', '#next-step')
    expect(screen.queryByRole('switch')).toBeNull()
    fireEvent.click(box)
    expect(screen.getByText('₹299/month')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Pay to keep your site live' }))
    expect(await screen.findByRole('heading', { name: 'Your site is live' })).toBeInTheDocument()
    expect(body(f)).toEqual({ action: 'autopay', languages: true })
  })

  it('keeps a phone\'s first screen for the site and its step: the menu beside the name, a short preview, no list of languages', () => {
    const { container } = view(site(trial), null, { multilingual: { priceInr: 99, lineStatus: null, endsAt: null, checkoutUrl: null, active: false, canAdd: false } })
    const row = screen.getByRole('heading', { level: 1, name: 'Acme Studio' }).parentElement!.parentElement!
    expect(row.className).toContain('max-md:flex-nowrap')
    expect(container.querySelector('.max-md\\:max-h-36')).not.toBeNull()
    const box = screen.getByRole('checkbox', { name: /^Also show it in more languages/ })
    expect(box.closest('label')!.querySelector('.max-md\\:hidden')?.textContent).toBeTruthy()
  })

  it('shows the API error when an action fails', async () => {
    mockFetch(false, { error: 'Wallet locked' })
    view(site())
    fireEvent.click(screen.getByRole('button', { name: /Pause site/ }))
    expect(await screen.findByText('Wallet locked')).toBeInTheDocument()
  })

  it('turning autopay off asks first, does nothing if declined, then says when the site goes offline', async () => {
    const f = mockFetch(true, site({ autopay: false, lineStatus: 'ending', endsAt: '2026-12-15T00:00:00Z' }))
    confirm.mockResolvedValueOnce(false)
    view(site())
    fireEvent.click(screen.getByRole('button', { name: /Turn off autopay/ }))
    await vi.waitFor(() => expect(confirm).toHaveBeenCalled())
    expect(confirm.mock.calls[0][0].message).toContain('acme.jeffi.site stays online until 15 Dec 2026')
    expect(sent(f)).toHaveLength(0)
    confirm.mockResolvedValueOnce(true)
    fireEvent.click(screen.getByRole('button', { name: /Turn off autopay/ }))
    expect(await screen.findByText('Autopay is off')).toBeInTheDocument()
    expect(action(f)).toBe('renew_off')
    expect(await screen.findByRole('heading', { name: 'Your site goes offline on 15 Dec 2026' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Keep your site live' })).toBeInTheDocument()
  })

  it('with more languages on, the question says they end with the site', async () => {
    mockFetch(true, site())
    confirm.mockClear()
    confirm.mockResolvedValueOnce(false)
    view(site(), null, { multilingual: { priceInr: 99, lineStatus: 'active', endsAt: null, checkoutUrl: null, active: true, canAdd: true } })
    fireEvent.click(screen.getByRole('button', { name: /Turn off autopay/ }))
    await vi.waitFor(() => expect(confirm).toHaveBeenCalled())
    expect(confirm.mock.calls[0][0].message).toBe(
      'acme.jeffi.site stays online until 15 Dec 2026, then goes offline. Your page and enquiries are kept. More languages end at the same time.'
    )
  })

  it('an unfinished payment leads back to Razorpay, with the amount it asks beside (the languages taken along too)', () => {
    view(site({ checkoutUrl: 'https://rzp.io/approve', autopay: false, monthlyInr: 299 }))
    expect(heading('Your payment isn’t finished')).toBeInTheDocument()
    expect(screen.getByText('Waiting for your payment')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Pay to keep your site live' })).toHaveAttribute('href', 'https://rzp.io/approve')
    expect(screen.getByText('₹299/month')).toBeInTheDocument()
  })

  it('taking the languages out of an unfinished payment: the step asks again, at the site’s price, with the languages offered', async () => {
    confirm.mockResolvedValue(true)
    const off = { priceInr: 99, lineStatus: null, endsAt: null, checkoutUrl: null, active: false, canAdd: false }
    const f = vi.fn<(...a: any[]) => any>(async (url: string) => ({ ok: true, json: async () => (String(url).includes('/multilingual') ? off : site({ ...trial, monthlyInr: 200 })) }))
    vi.stubGlobal('fetch', f)
    view(site({ ...trial, checkoutUrl: 'https://rzp.io/approve', monthlyInr: 299 }), null, { multilingual: { ...off, lineStatus: 'trial' } })
    expect(screen.getByText('₹299/month')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('switch'))
    expect(await screen.findByRole('button', { name: 'Pay to keep your site live' })).toBeInTheDocument()
    expect(screen.queryAllByRole('link').some(a => a.getAttribute('href') === 'https://rzp.io/approve')).toBe(false)
    expect(screen.getByText('₹200/month')).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: /^Also show it in more languages/ })).toBeInTheDocument()
    expect(sent(f).map((c: any[]) => String(c[0]))).toEqual(['/api/ecom/showcase/s1/multilingual?tenant=acme%20ws', '/api/ecom/showcase/s1/hosting?tenant=acme%20ws'])
  })

  it('with autopay set in the free days, the first charge is the whole subscription’s month', () => {
    view(site({ ...trial, autopay: true, monthlyInr: 299 }))
    expect(screen.getByText('Your first ₹299 is paid on 30 Nov 2026. Now share your site with your customers.')).toBeInTheDocument()
    expect(screen.getByText('Autopay is set: the first ₹299/month is charged on 30 Nov 2026.')).toBeInTheDocument()
  })

  it('offers a store once the site has had enquiries, and the offer can be put away', async () => {
    view(site(), plans, { hasStore: false, enquiries: 3 })
    expect(await screen.findByRole('heading', { name: 'Ready to sell online?' })).toBeInTheDocument()
    expect(screen.getByText('Orders with a cart and checkout')).toBeInTheDocument()
    expect(screen.getByText('Your business name and details come along.')).toBeInTheDocument()
    // The cheapest plan as the pricing page asks it, not its fee alone.
    expect(screen.getByText('From ₹2,081/month')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'See store plans' })).toHaveAttribute('href', '/onboard?mode=add-store')
    fireEvent.click(screen.getByRole('button', { name: 'Hide this offer' }))
    expect(screen.queryByRole('heading', { name: 'Ready to sell online?' })).toBeNull()
    expect(localStorage.getItem('showcase-upgrade-hidden:s1')).toBe('1')
    expect(screen.getByRole('link', { name: 'See store plans' })).toHaveAttribute('href', '/onboard?mode=add-store')
  })

  it('a new site without enquiries keeps the way to a store among the page actions', () => {
    view(site({ publishedAt: new Date().toISOString() }), plans, { hasStore: false })
    expect(screen.queryByRole('heading', { name: 'Ready to sell online?' })).toBeNull()
    expect(screen.getByRole('link', { name: 'See store plans' })).toHaveAttribute('href', '/onboard?mode=add-store')
  })

  it('an owner with a store is not offered another', () => {
    view(site({ unreadLeads: 4 }), plans, { enquiries: 9 })
    expect(screen.queryByRole('heading', { name: 'Ready to sell online?' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'See store plans' })).toBeNull()
  })

  it('a wallet-paid site leads to the monthly payment', () => {
    view(site({ lineStatus: 'legacy_wallet', graceUntil: '2026-12-31T00:00:00Z' }))
    expect(heading('Your site is still paid from your wallet')).toBeInTheDocument()
    expect(screen.getByText('Switch to the monthly payment by 31 Dec 2026 to keep it live.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Switch to monthly payment' })).toHaveAttribute('href', '/dashboard/billing/subscribe?tenant=acme%20ws')
  })

  it('a lapsed trial shows KeepOnline, and Keep puts the site on the subscription', async () => {
    const f = mockFetch(true, site())
    view(site({ status: 'paused', pauseReason: 'unpaid', lineStatus: 'trial', lapsed: true, autopay: false, free: false }), plans)
    expect(screen.getByText('Your free trial has ended')).toBeInTheDocument()
    expect(screen.getByText('Offline · unpaid')).toBeInTheDocument()
    expect(heading('Your site is offline')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Go live again/ })).toBeNull()
    expect(screen.getByRole('link', { name: /Basic/ })).toHaveAttribute('href', '/onboard?mode=add-store&plan=basic')
    fireEvent.click(screen.getByRole('button', { name: /Keep Showcase/ }))
    expect(await screen.findByText('Your site is on your subscription')).toBeInTheDocument()
    expect(action(f)).toBe('resume')
  })

  it('a site free with a coupon says so under its payment', () => {
    view(site({ lineStatus: 'trial', autopay: false, free: true, trialEndsAt: '2027-03-01T06:00:00Z', paidUntil: '2027-03-01T06:00:00Z', coupon: { code: 'SITE2', freeUntil: '2027-03-01T06:00:00Z', monthsLeft: 0 } }))
    expect(screen.getByText(/^Free with coupon SITE2 until .*2027$/)).toBeInTheDocument()
  })

  it('a site without a coupon says nothing of one', () => {
    view(site())
    expect(screen.queryByText(/with coupon/)).toBeNull()
  })
})
