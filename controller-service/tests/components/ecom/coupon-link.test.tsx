import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, waitFor } from '@testing-library/react'

const m = vi.hoisted(() => ({ toast: vi.fn() }))
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: m.toast }) }))

import CouponLink from '@controller/app/(ecom)/ecom/CouponLink'
import { linkTold, onCouponsChanged } from '@controller/app/(ecom)/ecom/_ui/coupons'

const coupon = { claimId: 'c1', code: 'START50', usableUntil: '2099-02-01T06:00:00.000Z', benefits: [{ benefit: { kind: 'design', design: 'ai', percentOff: 50 }, state: 'open' }] }
const fetchMock = vi.fn()
const answer = (status: number, body: unknown) => fetchMock.mockImplementation(async () => new Response(JSON.stringify(body), { status }))
/** Whether the welcome card may come up. */
const told = () => Promise.race([linkTold().then(() => true), new Promise(res => setTimeout(() => res(false), 20))])

let came: ReturnType<typeof vi.fn>
let off: () => void
beforeEach(() => {
  m.toast.mockReset()
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
  came = vi.fn()
  off = onCouponsChanged(came as () => void)
})
afterEach(() => {
  off()
  cleanup()
  vi.unstubAllGlobals()
})

describe('CouponLink', () => {
  it('takes the code as soon as the owner is signed in, and says once what it gives', async () => {
    answer(200, { coupon })
    const { rerender, container } = render(<CouponLink code="START50" signedIn={false} />)
    expect(container.innerHTML).toBe('')
    expect(fetchMock).not.toHaveBeenCalled()
    expect(await told()).toBe(false)

    rerender(<CouponLink code="START50" signedIn />)
    await waitFor(() => expect(m.toast).toHaveBeenCalledTimes(1))
    expect(fetchMock.mock.calls[0][0]).toBe('/api/ecom/coupons')
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ code: 'START50', from: 'link' })
    const [message, type, more] = m.toast.mock.calls[0]
    expect([message, type]).toEqual(['Coupon START50 is yours', 'success'])
    expect(more.sub).toMatch(/^50% off the site design by AI · Use it by .*2099$/)
    expect(came).toHaveBeenCalledTimes(1)
    // The welcome card waits until this is read.
    expect(await told()).toBe(false)
    more.action.onClick()
    expect(await told()).toBe(true)

    rerender(<CouponLink code="START50" signedIn />)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('says why a code can’t be used', async () => {
    answer(409, { error: 'x', reason: 'ended' })
    render(<CouponLink code="OLD-ONE" signedIn />)
    await waitFor(() => expect(m.toast).toHaveBeenCalledWith('Coupon OLD-ONE can’t be used', 'warning', expect.objectContaining({ sub: 'This coupon has ended.' })))
    expect(came).not.toHaveBeenCalled()
  })

  it('says nothing without an answer, holds nothing up, and tries again with the next page', async () => {
    answer(502, {})
    const { rerender } = render(<CouponLink code="START50" signedIn />)
    await waitFor(async () => expect(await told()).toBe(true))
    expect(m.toast).not.toHaveBeenCalled()
    answer(200, { coupon })
    rerender(<CouponLink code="START50" signedIn />)
    await waitFor(() => expect(m.toast).toHaveBeenCalledWith('Coupon START50 is yours', 'success', expect.anything()))
  })

  it('does nothing without a code', async () => {
    render(<CouponLink code={null} signedIn />)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
