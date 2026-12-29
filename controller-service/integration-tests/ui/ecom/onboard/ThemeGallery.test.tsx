import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'

const m = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), pay: vi.fn(), toast: vi.fn(), applied: vi.fn() }))
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: m.toast }) }))
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => async () => true }))
vi.mock('@controller/app/(ecom)/ecom/onboard/_studio/api', async orig => ({ ...(await orig<any>()), studioGet: m.get, studioPost: m.post }))
vi.mock('@controller/app/(ecom)/ecom/onboard/_studio/pay', async orig => ({ ...(await orig<any>()), payForDesign: m.pay }))

import ThemeGallery, { fetchThemes } from '@controller/app/(ecom)/ecom/onboard/_studio/ThemeGallery'
import { StudioError, type StudioView } from '@controller/app/(ecom)/ecom/onboard/_studio/api'

const coupon = { claimId: 'c1', code: 'START50', usableUntil: null, benefits: [{ benefit: { kind: 'design', design: 'any', percentOff: 50 }, state: 'open' }] }
/** An owner's studio before a design is paid for; the theme costs ₹500, less a coupon's `off`. */
const at = (off: number | null, session: object = {}): StudioView =>
  ({
    ai: { available: true },
    quote: { pay: 'india', theme: { listInr: 1000, priceInr: 500, creditInr: 0, couponInr: off, couponCode: off ? 'START50' : null, totalInr: 500 - (off ?? 0), gstInr: 0 } },
    session: { id: 's1', pages: {}, design_paid_at: null, free_promised_at: null, free_used_at: null, ...session },
    allowance: { free: 'available', payFirst: true },
  }) as any

function Gallery({ first, ownPrice = true }: { first: StudioView; ownPrice?: boolean }) {
  const [view, setView] = useState(first)
  const onPrice = async () => {
    const v = await m.get()
    setView(v)
    return v
  }
  return <ThemeGallery name="Asha Silks" view={view} available={{ minimalist: { pages: 8, keys: [] } }} {...(ownPrice ? { onPrice } : {})} onView={setView} onApplied={m.applied} onRetry={() => {}} />
}

beforeEach(() => {
  for (const f of Object.values(m)) f.mockReset()
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => new Response(JSON.stringify(init?.method === 'POST' ? { coupon } : { coupons: [], offer: null }))))
})
afterEach(() => vi.unstubAllGlobals())

describe('ThemeGallery, when the themes cannot be read', () => {
  it('says so in place of the styles, and reads them again on a press', () => {
    const again = vi.fn()
    render(<ThemeGallery name="Asha Silks" view={at(null)} available={null} onView={() => {}} onApplied={m.applied} onRetry={again} />)
    expect(screen.getByRole('alert')).toHaveTextContent('The ready-made themes couldn’t be loaded.')
    expect(screen.queryByRole('button', { name: /^Use for/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Check again' }))
    expect(again).toHaveBeenCalledTimes(1)
  })

  it('only after three tries', async () => {
    vi.useFakeTimers()
    try {
      const available = { minimalist: { pages: 8, keys: [] } }
      const ask = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(new Response('{}', { status: 502 })).mockResolvedValueOnce(new Response(JSON.stringify({ available })))
      vi.stubGlobal('fetch', ask)
      const read = fetchThemes()
      await vi.runAllTimersAsync()
      expect(await read).toEqual(available)
      ask.mockReset().mockResolvedValue(null)
      const failed = fetchThemes()
      await vi.runAllTimersAsync()
      expect(await failed).toBeNull()
      expect(ask).toHaveBeenCalledTimes(3)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('ThemeGallery, a theme still to be paid for', () => {
  it('takes a coupon under the price, and every theme then asks for what is left', async () => {
    render(<Gallery first={at(null)} />)
    expect(screen.getAllByRole('button', { name: 'Use for ₹500' })).toHaveLength(5)
    m.get.mockResolvedValue(at(250))
    fireEvent.change(screen.getByLabelText('Coupon code'), { target: { value: 'START50' } })
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }))
    expect(await screen.findByText('Coupon START50: −₹250')).toBeInTheDocument()
    const paid = at(250, { design_paid_at: '2026-12-26T00:00:00Z' })
    m.pay.mockResolvedValue(paid)
    m.post.mockResolvedValue(paid)
    fireEvent.click(screen.getAllByRole('button', { name: 'Use for ₹250' })[0])
    await waitFor(() => expect(m.applied).toHaveBeenCalledTimes(1))
    expect(m.pay).toHaveBeenCalledWith('theme', expect.objectContaining({ total: 250, theme: expect.stringMatching(/^minimalist\./) }))
    expect(screen.queryByLabelText('Coupon code')).toBeNull()
  })

  it('is used for free when the coupon covers it', async () => {
    const paid = at(500, { design_paid_at: '2026-12-26T00:00:00Z' })
    m.pay.mockResolvedValue(paid)
    m.post.mockResolvedValue(paid)
    render(<Gallery first={at(500)} />)
    fireEvent.click(screen.getAllByRole('button', { name: 'Use for free' })[0])
    await waitFor(() => expect(m.applied).toHaveBeenCalledTimes(1))
    expect(m.pay).toHaveBeenCalledWith('theme', expect.objectContaining({ total: 0 }))
  })

  it('a coupon used in another tab: the new price is said, and no theme is applied', async () => {
    m.pay.mockRejectedValueOnce(new StudioError('The price has changed.', 409, 'price_changed'))
    m.get.mockResolvedValue(at(null))
    render(<Gallery first={at(250)} />)
    fireEvent.click(screen.getAllByRole('button', { name: 'Use for ₹250' })[0])
    await waitFor(() => expect(m.toast).toHaveBeenCalledWith('The price is now ₹500. Press the button again to go ahead.', 'info'))
    expect(screen.getAllByRole('button', { name: 'Use for ₹500' })[0]).toBeEnabled()
    expect(m.post).not.toHaveBeenCalled()
    expect(m.applied).not.toHaveBeenCalled()
  })

  it('asks for no code where themes cost nothing (a Showcase, a design paid for)', () => {
    const { unmount } = render(<Gallery first={at(null, { design_paid_at: '2026-12-26T00:00:00Z' })} />)
    expect(screen.queryByLabelText('Coupon code')).toBeNull()
    unmount()
    render(<Gallery first={at(null)} ownPrice={false} />)
    expect(screen.queryByLabelText('Coupon code')).toBeNull()
  })
})
