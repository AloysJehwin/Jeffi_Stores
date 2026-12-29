import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

const m = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('@controller/app/(ecom)/ecom/onboard/_studio/api', async orig => ({ ...(await orig<any>()), studioGet: m.get }))

import GiftCard from '@controller/app/(ecom)/ecom/onboard/_studio/GiftCard'
import { couponsChanged, tellLinkFirst } from '@controller/app/(ecom)/ecom/_ui/coupons'

type Cut = { ai?: number; theme?: number }
const line = (listInr: number, off = 0) => ({ listInr, priceInr: listInr / 2, creditInr: 0, couponInr: off || null, couponCode: off ? 'START50' : null, totalInr: listInr / 2 - off, gstInr: 0 })
/** The studio of an owner who hasn't paid for a design; a coupon takes `ai` or `theme` rupees off. */
const studio = ({ ai, theme }: Cut = {}, allowance: object = {}) =>
  ({ ai: { available: true }, session: null, quote: { pay: 'india', ai: line(2000, ai), theme: line(1000, theme) }, allowance: { free: 'available', payFirst: true, ...allowance } }) as any

const design = { kind: 'design', design: 'ai', percentOff: 50 }
const plan = { kind: 'plan', percentOff: 50, amountOffInr: null, months: 3, plans: null }
const offerOf = (benefit: object, endsAt: string | null = null) => ({ code: 'START50', benefits: [benefit], endsAt })
let offer: object | null
let answer: { status: number; body: unknown }
const posts: any[] = []

const onSeen = vi.fn()
const draw = (seen = false) => render(<GiftCard seen={seen} onSeen={onSeen} />)
const card = () => screen.findByRole('status', {}, { timeout: 3000 })
/** Longer than the card takes to come up. */
const settle = () => act(() => new Promise<void>(res => setTimeout(res, 1200)))

beforeEach(() => {
  localStorage.clear()
  offer = null
  posts.length = 0
  onSeen.mockReset()
  m.get.mockReset().mockResolvedValue(studio())
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method !== 'POST') return new Response(JSON.stringify({ coupons: [], offer }))
    posts.push(JSON.parse(String(init.body)))
    return new Response(JSON.stringify(answer.body), { status: answer.status })
  }))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('GiftCard', () => {
  it('without a coupon: the gift as before, told once', async () => {
    draw()
    expect(await card()).toHaveTextContent('50% off your AI site design')
    expect(screen.getByRole('status')).toHaveTextContent('you pay ₹1,000 instead of ₹2,000')
    expect(screen.queryByRole('button', { name: 'Take it' })).toBeNull()
    await waitFor(() => expect(onSeen).toHaveBeenCalledTimes(1))
    cleanup()
    m.get.mockClear()
    draw()
    await settle()
    expect(screen.queryByRole('status')).toBeNull()
    expect(m.get).not.toHaveBeenCalled()
  })

  it('with a coupon for the design: what the owner really pays, down to nothing', async () => {
    offer = offerOf(plan)
    m.get.mockResolvedValue(studio({ ai: 500 }))
    draw()
    expect(await card()).toHaveTextContent('Your AI site design for ₹500')
    expect(screen.getByRole('status')).toHaveTextContent('your coupon START50 you pay ₹500 instead of ₹2,000')
    // Their own coupon first: nothing else is offered beside it.
    expect(screen.queryByRole('button', { name: 'Take it' })).toBeNull()
    cleanup()
    localStorage.clear()
    m.get.mockResolvedValue(studio({ ai: 1000 }))
    draw()
    expect(await card()).toHaveTextContent('A free site design by AI')
    expect(screen.getByRole('status')).toHaveTextContent('you pay ₹0 instead of ₹2,000')
  })

  it('with a coupon only for a ready-made theme: what that costs', async () => {
    m.get.mockResolvedValue(studio({ theme: 250 }))
    draw()
    expect(await card()).toHaveTextContent('A ready-made theme for ₹250')
    expect(screen.getByRole('status')).toHaveTextContent('you pay ₹250 instead of ₹1,000')
  })

  it('offers a coupon the portal has; taken, the same card says what the design costs with it', async () => {
    offer = offerOf(design, '2099-01-31T06:00:00.000Z')
    draw()
    expect(await card()).toHaveTextContent('50% off the site design by AI')
    expect(screen.getByRole('status')).toHaveTextContent(/It’s yours with coupon START50, and we apply it for you\. Take it by .*2099\./)
    expect(onSeen).not.toHaveBeenCalled()
    answer = { status: 200, body: { coupon: { claimId: 'c1', code: 'START50', usableUntil: null, benefits: [{ benefit: design, state: 'open' }] } } }
    m.get.mockResolvedValue(studio({ ai: 500 }))
    const heard = vi.fn()
    window.addEventListener('jeffi:coupons-changed', heard)
    fireEvent.click(screen.getByRole('button', { name: 'Take it' }))
    expect(await screen.findByText('Your AI site design for ₹500')).toBeInTheDocument()
    window.removeEventListener('jeffi:coupons-changed', heard)
    expect(posts).toEqual([{ code: 'START50', from: 'offer' }])
    expect(heard).toHaveBeenCalledTimes(1)
    expect(screen.getAllByRole('status')).toHaveLength(1)
    expect(screen.getByRole('button', { name: 'Got it' })).toHaveFocus()
    await waitFor(() => expect(onSeen).toHaveBeenCalledTimes(1))
  })

  it('offers it to somebody who saw the gift before, once, and says when something else than the design was taken', async () => {
    offer = offerOf(plan)
    draw(true)
    expect(await card()).toHaveTextContent('50% off your plan for 3 months')
    answer = { status: 200, body: { coupon: { claimId: 'c1', code: 'START50', usableUntil: '2099-02-01T06:00:00.000Z', benefits: [{ benefit: plan, state: 'open' }] } } }
    fireEvent.click(screen.getByRole('button', { name: 'Take it' }))
    expect(await screen.findByText('Coupon START50 is yours')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent(/50% off your plan for 3 months · Use it by .*2099/)
    cleanup()
    m.get.mockClear()
    draw(true)
    await settle()
    expect(screen.queryByRole('status')).toBeNull()
    expect(m.get).not.toHaveBeenCalled()
  })

  it('says why the offer can’t be taken any more', async () => {
    offer = offerOf(design)
    draw()
    await card()
    answer = { status: 409, body: { error: 'x', reason: 'usedUp' } }
    fireEvent.click(screen.getByRole('button', { name: 'Take it' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('This coupon has been taken as often as it can be.')
    answer = { status: 502, body: {} }
    fireEvent.click(screen.getByRole('button', { name: 'Take it' }))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('The coupon could not be checked. Try again.'))
  })

  it('offers no design coupon to an owner who pays nothing for the design here', async () => {
    offer = offerOf(design)
    m.get.mockResolvedValue({ ...studio({}, { payFirst: false }), quote: undefined })
    draw()
    expect(await card()).toHaveTextContent('You\'ve earned a free AI site generation')
    expect(screen.queryByRole('button', { name: 'Take it' })).toBeNull()
  })

  it('waits until a link’s coupon has been said', async () => {
    const said = tellLinkFirst()
    draw()
    await settle()
    expect(m.get).not.toHaveBeenCalled()
    expect(screen.queryByRole('status')).toBeNull()
    said()
    expect(await card()).toBeInTheDocument()
  })

  it('on phones: one sentence with the price and its ×, nothing beside it', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('max-width'), media: q, addEventListener() {}, removeEventListener() {} }))
    draw()
    expect(await card()).toHaveTextContent(/^AI site design: ₹1,000 instead of ₹2,000, at the Your site step\.$/)
    expect(screen.getByRole('button', { name: 'Dismiss' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Got it' })).toBeNull()
  })

  it('on phones with a coupon offered: the offer and Take it, in the same sentence', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('max-width'), media: q, addEventListener() {}, removeEventListener() {} }))
    offer = offerOf(design, '2099-01-01T00:00:00Z')
    draw(true)
    expect(await card()).toHaveTextContent('50% off the site design by AI')
    expect(screen.getByRole('button', { name: 'Take it' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Not now' })).toBeNull()
  })

  it('follows a coupon typed at the payment while it is up, and goes when the design is paid for', async () => {
    draw()
    await card()
    // It listens for coupons from the moment it tells that it was seen.
    await waitFor(() => expect(onSeen).toHaveBeenCalled())
    m.get.mockResolvedValue(studio({ ai: 500 }))
    act(() => couponsChanged())
    expect(await screen.findByText('Your AI site design for ₹500')).toBeInTheDocument()
    m.get.mockResolvedValue(studio({}, { designPaid: 'ai' }))
    act(() => couponsChanged())
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull(), { timeout: 3000 })
  })
})
