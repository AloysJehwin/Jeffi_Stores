import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import CouponField from '@controller/app/(ecom)/ecom/_ui/CouponField'
import { couponsChanged } from '@controller/app/(ecom)/ecom/_ui/coupons'
import type { OwnerCoupon } from '@controller/lib/platform-coupons/types'

const freeAi: OwnerCoupon = { claimId: 'c1', code: 'FREEAI', usableUntil: '2099-02-01T06:00:00.000Z', benefits: [{ benefit: { kind: 'design', design: 'ai', percentOff: 100 }, state: 'open' }] }
const credit: OwnerCoupon = { claimId: 'c2', code: 'CREDIT', usableUntil: null, benefits: [{ benefit: { kind: 'wallet_credit', amountInr: 250 }, state: 'open' }] }

let mine: OwnerCoupon[]
let answer: { status: number; body: unknown }
const calls: { url: string; method: string; body?: any }[] = []

beforeEach(() => {
  mine = []
  answer = { status: 200, body: { coupon: freeAi } }
  calls.length = 0
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : undefined })
    if (method === 'GET') return new Response(JSON.stringify({ coupons: mine, offer: null }))
    if (method === 'DELETE') return new Response('{"ok":true}')
    return new Response(JSON.stringify(answer.body), { status: answer.status })
  }))
})
afterEach(() => vi.unstubAllGlobals())

const type = (code: string) => {
  fireEvent.change(screen.getByLabelText('Coupon code'), { target: { value: code } })
  fireEvent.click(screen.getByRole('button', { name: 'Apply' }))
}

describe('CouponField', () => {
  it('takes a code, says what it gives and until when, and has the price read again', async () => {
    const onChange = vi.fn()
    render(<CouponField from="your_site" kinds={['design']} onChange={onChange} />)
    expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled()
    type('freeai')
    const row = (await screen.findByText('FREEAI')).closest('li')!
    expect(within(row).getByText('A free site design by AI')).toBeInTheDocument()
    expect(within(row).getByText(/^Use it by .*2099$/)).toBeInTheDocument()
    expect(calls.find(c => c.method === 'POST')).toMatchObject({ url: '/api/ecom/coupons', body: { code: 'FREEAI', from: 'your_site' } })
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(screen.getByLabelText('Coupon code')).toHaveValue('')
  })

  it('says why a code is refused, and that too many were tried', async () => {
    render(<CouponField from="billing" kinds={['plan']} />)
    answer = { status: 409, body: { error: 'x', reason: 'usedUp' } }
    type('LATE')
    expect(await screen.findByRole('alert')).toHaveTextContent('This coupon has been taken as often as it can be.')
    answer = { status: 429, body: { error: 'x' } }
    type('LATE')
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Too many tries. Wait a minute and try again.'))
    answer = { status: 502, body: {} }
    type('LATE')
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('The coupon could not be checked. Try again.'))
  })

  it('shows one that came by a link or an offer meanwhile, and has the price read again', async () => {
    const onChange = vi.fn()
    render(<CouponField from="your_site" kinds={['design']} onChange={onChange} />)
    await waitFor(() => expect(calls).toHaveLength(1))
    mine = [freeAi]
    act(() => couponsChanged())
    expect(await screen.findByText('FREEAI')).toBeInTheDocument()
    expect(onChange).toHaveBeenCalledTimes(1)
  })

  it('a coupon for something else is kept, and it says that nothing changes here', async () => {
    answer = { status: 200, body: { coupon: credit } }
    render(<CouponField from="your_site" kinds={['design']} />)
    type('CREDIT')
    expect(await screen.findByRole('alert')).toHaveTextContent('Saved for later, it changes nothing here. It gives you: ₹250 for your wallet')
    expect(screen.queryByRole('listitem')).toBeNull()
  })

  it('says that a coupon went into the wallet at once, with the way there on Billing', async () => {
    const paid: OwnerCoupon = { ...credit, benefits: [{ ...credit.benefits[0], state: 'used' }] }
    answer = { status: 200, body: { coupon: paid } }
    const { unmount } = render(<CouponField from="billing" kinds={['plan', 'addon', 'wallet_credit']} />)
    type('CREDIT')
    const said = await screen.findByRole('status')
    expect(said).toHaveTextContent('₹250 is in your wallet.')
    expect(within(said).getByRole('link', { name: 'your wallet' })).toHaveAttribute('href', '/dashboard/wallet')
    // The next code starts anew.
    answer = { status: 409, body: { error: 'x', reason: 'taken' } }
    type('CREDIT')
    expect(await screen.findByRole('alert')).toHaveTextContent('You have used this coupon already.')
    expect(screen.queryByRole('status')).toBeNull()
    unmount()

    // Typed where only a design is paid, it isn't saved for later: it is there.
    answer = { status: 200, body: { coupon: paid } }
    render(<CouponField from="your_site" kinds={['design']} />)
    type('CREDIT')
    expect(await screen.findByRole('status')).toHaveTextContent('₹250 is in your wallet.')
    expect(screen.queryByRole('link')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('shows what the owner took before; one held by a payment can’t be removed', async () => {
    mine = [freeAi, { ...freeAi, claimId: 'c3', code: 'HELD', benefits: [{ ...freeAi.benefits[0], state: 'held' }] }, { ...freeAi, claimId: 'c4', code: 'GONE', usableUntil: '2020-01-01T00:00:00.000Z' }]
    const onChange = vi.fn()
    render(<CouponField from="your_site" kinds={['design']} onChange={onChange} />)
    expect(await screen.findByText('HELD')).toBeInTheDocument()
    expect(screen.queryByText('GONE')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Remove coupon HELD' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Remove coupon FREEAI' }))
    await waitFor(() => expect(screen.queryByText('FREEAI')).toBeNull())
    expect(calls.find(c => c.method === 'DELETE')?.url).toBe('/api/ecom/coupons/c1')
    expect(onChange).toHaveBeenCalledTimes(1)
  })
})
