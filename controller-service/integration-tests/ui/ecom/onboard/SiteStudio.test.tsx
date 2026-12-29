import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react'

const m = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), pay: vi.fn(), toast: vi.fn(), themes: vi.fn() }))
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: m.toast }) }))
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => async () => true }))
vi.mock('@controller/app/(ecom)/ecom/onboard/_studio/api', async orig => ({ ...(await orig<any>()), studioGet: m.get, studioPost: m.post }))
vi.mock('@controller/app/(ecom)/ecom/onboard/_studio/pay', async orig => ({ ...(await orig<any>()), payForDesign: m.pay }))
vi.mock('@controller/app/(ecom)/ecom/onboard/_studio/ThemeGallery', () => ({
  default: ({ available, onRetry }: { available: object | null; onRetry: () => void }) => (available ? <p>The themes</p> : <button type="button" onClick={onRetry}>Read the themes again</button>),
  fetchThemes: m.themes,
}))
vi.mock('@controller/app/(ecom)/ecom/onboard/_studio/BuildStep', () => ({ default: () => <p>The build</p> }))

import SiteStudio, { studioSummary, summaryAfter, type StudioSummary } from '@controller/app/(ecom)/ecom/onboard/_studio/SiteStudio'
import { designPaidFor, paidSomething, siteGap } from '@controller/app/(ecom)/ecom/onboard/_studio/site-step'
import { StudioError } from '@controller/app/(ecom)/ecom/onboard/_studio/api'
import { couponsChanged } from '@controller/app/(ecom)/ecom/_ui/coupons'

const theme = { primary: '#1f3a5f', accent: '#d08c2e', neutral: '#57534e', fontDisplay: 'Fraunces', fontBody: 'Inter', radius: 'lg', buttonShape: 'pill' }
const direction = { id: 'd1', name: 'Ink and paper', theme, feel: 'editorial', layoutFeel: 'Wide rows', rationale: 'Paper colours', fontsHref: '' }
const line = (listInr: number, priceInr: number, gstInr: number) => ({ listInr, priceInr, gstInr, creditInr: 0, couponInr: null, couponCode: null, totalInr: priceInr })
const quote = { pay: 'india', ai: line(2000, 1000, 152.54), theme: line(1000, 500, 76.27) }
const session = {
  id: 's1', product: 'store', status: 'direction', answers: {}, brief: { storeName: 'Asha Silks', references: [] }, directions: [direction], direction, pages: {},
  plan: { pages: [{ key: 'store:home', label: 'Home', enabled: true, sections: [] }], themed: [] }, design_paid_at: null, free_promised_at: null, free_used_at: null,
}
const allowance = { free: 'available', payFirst: true, helpLeft: 30, correctionsLeft: 1, correctionsPerWeek: 1, correctionPriceInr: 20, correctionUnits: { tweak: 1, page: 5 } }
const unpaid = { ai: { available: true }, quote, session, allowance } as any
const building = {
  ...unpaid, session: { ...session, status: 'building', design_paid_at: '2026-12-26T00:00:00Z', pages: { 'store:home': { sections: [] } } }, allowance: { ...allowance, free: 'resume', payFirst: false, designPaid: 'ai' },
}

const draw = () => render(<SiteStudio mode="ai" onModeChange={() => {}} storeName="Asha Silks" logoUrl={null} categories={['Sarees']} onSummary={() => {}} />)
const scrolled = vi.fn()

beforeEach(() => {
  for (const f of Object.values(m)) f.mockReset()
  m.themes.mockResolvedValue({ classic: {} })
  scrolled.mockReset()
  Element.prototype.scrollIntoView = scrolled
})

describe('what the wizard keeps on its other steps', () => {
  it('a design still to be paid for before the studio is started, beside the brief the draft holds', () => {
    const draft = { ...studioSummary(unpaid), pay: undefined, free: null, description: 'Handloom sarees' }
    expect(summaryAfter(draft, { ...unpaid, session: null, allowance: { free: 'available' } })).toEqual({ ...draft, pay: 'here', free: 'available' })
    expect(summaryAfter(draft, building)).toMatchObject({ building: true, description: '' })
  })
})

describe('when Your site is done', () => {
  const sum = (over: Partial<StudioSummary> = {}): StudioSummary => ({ free: 'available', ready: false, pages: 0, style: null, themed: false, description: '', references: [], ...over })

  it('our standard design at once; nothing chosen is not done', () => {
    expect(siteGap('self', sum({ pay: 'here' }))).toBeNull()
    expect(siteGap('self', sum({ free: null }))).toBeNull()
    expect(siteGap(null, sum({ ready: true }))).toBe('choose')
  })

  it('a theme or the AI waits for its payment where it can be paid here, quietly while the studio is read', () => {
    expect(siteGap('theme', sum({ pay: 'here' }))).toBe('pay')
    expect(siteGap('ai', sum({ pay: 'here', description: 'Handloom silk sarees' }))).toBe('pay')
    expect(siteGap('ai', sum({ pay: 'theme' }))).toBe('pay')
    expect(siteGap('theme', sum({ free: null }))).toBe('wait')
  })

  it('done once paid for, being built or made, and where it cannot be paid here (as before)', () => {
    expect(siteGap('theme', sum({ pay: 'theme' }))).toBeNull()
    expect(siteGap('theme', sum({ pay: 'paid' }))).toBeNull()
    expect(siteGap('ai', sum({ pay: 'paid', aiOut: true }))).toBeNull()
    expect(siteGap('ai', sum({ pay: 'here', building: true }))).toBeNull()
    expect(siteGap('theme', sum({ pay: 'here', ready: true }))).toBeNull()
    expect(siteGap('theme', sum())).toBeNull()
    expect(siteGap('ai', sum())).toBe('brief')
    expect(siteGap('ai', sum({ description: 'Handloom silk sarees' }))).toBeNull()
  })

  it('paid for only by the payment for that design (an AI design covers a theme)', () => {
    expect(designPaidFor('theme', sum({ pay: 'theme' }))).toBe(true)
    expect(designPaidFor('ai', sum({ pay: 'theme' }))).toBe(false)
    expect(designPaidFor('theme', sum({ pay: 'paid' }))).toBe(true)
    expect(designPaidFor('ai', sum())).toBe(false)
    // Our standard design is free, whatever was paid for before it was chosen.
    for (const pay of ['theme', 'paid'] as const) {
      expect(designPaidFor('self', sum({ pay }))).toBe(false)
      expect(paidSomething(sum({ pay }))).toBe(true)
    }
    expect(paidSomething(sum({ pay: 'here' }))).toBe(false)
  })
})

describe('Your site', () => {
  it('starts a new application with nothing chosen: three cards, each price on a line of its own, ours free', async () => {
    m.get.mockResolvedValue(unpaid)
    render(<SiteStudio mode={null} onModeChange={() => {}} storeName="Asha Silks" logoUrl={null} categories={['Sarees']} onSummary={() => {}} />)
    expect(await screen.findByText(/Worth ₹1,000, yours for ₹500/)).toBeInTheDocument()
    expect(screen.getByText(/Worth ₹2,000, yours for ₹1,000/)).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: /Our standard design/ })).toHaveTextContent('Free')
    expect(screen.getAllByRole('radio').map(r => r.getAttribute('aria-checked'))).toEqual(['false', 'false', 'false'])
    expect(screen.queryByRole('button', { name: /Build my site with this look/ })).toBeNull()
  })

  it('keeps a paid AI design chosen while the AI is out, and says it is built once it is back', async () => {
    const changed = vi.fn()
    m.get.mockResolvedValue({ ...unpaid, ai: { available: false }, session: { ...session, design_paid_at: '2026-12-29T09:00:00Z', design_kind: 'ai' }, allowance: { ...allowance, payFirst: false, designPaid: 'ai' } })
    render(<SiteStudio mode="ai" onModeChange={changed} storeName="Asha Silks" logoUrl={null} categories={['Sarees']} onSummary={() => {}} />)
    expect(await screen.findByText('Your design is paid for. The AI builds it as soon as it is back.')).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: /Design it with AI/ })).toHaveTextContent('Paid')
    expect(changed).not.toHaveBeenCalled()
  })

  it('themes that could not be read change no choice, and are asked for again', async () => {
    const changed = vi.fn()
    m.get.mockResolvedValue(unpaid)
    m.themes.mockResolvedValueOnce(null)
    render(<SiteStudio mode="theme" onModeChange={changed} storeName="Asha Silks" logoUrl={null} categories={['Sarees']} onSummary={() => {}} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Read the themes again' }))
    expect(await screen.findByText('The themes')).toBeInTheDocument()
    expect(m.themes).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('radio', { name: /ready-made theme/ })).toHaveAttribute('aria-checked', 'true')
    expect(changed).not.toHaveBeenCalled()
  })

  it('with no theme ready our standard design is taken, but never over one paid for or promised', async () => {
    m.themes.mockResolvedValue({})
    const theme = (over: object, changed: () => void) => {
      m.get.mockResolvedValue({ ...unpaid, ...over })
      return render(<SiteStudio mode="theme" onModeChange={changed} storeName="Asha Silks" logoUrl={null} categories={['Sarees']} onSummary={() => {}} />)
    }
    const taken = vi.fn()
    const { unmount } = theme({}, taken)
    await waitFor(() => expect(taken).toHaveBeenCalledWith('self'))
    unmount()
    for (const over of [{ allowance: { ...allowance, payFirst: false, designPaid: 'theme' } }, { session: { ...session, free_promised_at: '2026-12-25T10:00:00Z' } }]) {
      const changed = vi.fn()
      const page = theme(over, changed)
      await waitFor(() => expect(screen.queryByRole('radio', { name: /ready-made theme/ })).toBeNull())
      await act(() => new Promise(r => setTimeout(r, 20)))
      expect(changed).not.toHaveBeenCalled()
      page.unmount()
    }
  })

  it('with a theme paid for, the way out of paying for the AI leads back to that theme', async () => {
    const changed = vi.fn()
    m.get.mockResolvedValue({ ...unpaid, session: { ...session, design_paid_at: '2026-12-29T09:00:00Z', design_kind: 'theme' }, allowance: { ...allowance, designPaid: 'theme' } })
    render(<SiteStudio mode="ai" onModeChange={changed} storeName="Asha Silks" logoUrl={null} categories={['Sarees']} onSummary={() => {}} />)
    fireEvent.click(await screen.findByRole('button', { name: /Build my site with this look/ }))
    expect(screen.queryByRole('button', { name: /build it myself/ })).toBeNull()
    fireEvent.click(screen.getAllByRole('button', { name: 'Go back to my theme' })[0])
    expect(changed).toHaveBeenCalledWith('theme')
  })

  it('names both prices on the choices, and takes the payment for the chosen look right there', async () => {
    m.get.mockResolvedValue(unpaid)
    draw()
    expect(await screen.findByText(/Worth ₹2,000, yours for ₹1,000/)).toBeInTheDocument()
    expect(screen.getByText(/Worth ₹1,000, yours for ₹500/)).toBeInTheDocument()
    expect(screen.queryByText(/generation is free/)).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: /Build my site with this look/ }))
    expect(screen.getByText(/including ₹152\.54 GST/)).toBeInTheDocument()
    m.pay.mockRejectedValueOnce(new StudioError('Payment could not be started. Try again.', 502, 'order_failed'))
    fireEvent.click(screen.getByRole('button', { name: 'Pay ₹1,000 and build' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Payment could not be started. Try again.')

    m.pay.mockResolvedValueOnce(building)
    fireEvent.click(screen.getByRole('button', { name: 'Pay ₹1,000 and build' }))
    expect(await screen.findByText('The build')).toBeInTheDocument()
    expect(m.pay).toHaveBeenLastCalledWith('ai', expect.objectContaining({ pay: 'india' }))
  })

  describe('with a coupon', () => {
    const coupon = { claimId: 'c1', code: 'START50', usableUntil: null, benefits: [{ benefit: { kind: 'design', design: 'ai', percentOff: 50 }, state: 'open' }] }
    /** The studio once a coupon takes `off` rupees from the AI's design. */
    const less = (off: number, gstInr: number) => ({ ...unpaid, quote: { ...quote, ai: { ...quote.ai, couponInr: off, couponCode: 'START50', totalInr: 1000 - off, gstInr } } })
    const toPayment = async () => fireEvent.click(await screen.findByRole('button', { name: /Build my site with this look/ }))

    beforeEach(() => {
      vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => new Response(JSON.stringify(init?.method === 'POST' ? { coupon } : { coupons: [], offer: null }))))
    })
    afterEach(() => vi.unstubAllGlobals())

    it('a code taken at the payment: the price is read again, and only what is left is asked for', async () => {
      m.get.mockResolvedValueOnce(unpaid)
      draw()
      await toPayment()
      m.get.mockResolvedValue(less(500, 76.27))
      fireEvent.change(screen.getByLabelText('Coupon code'), { target: { value: 'start50' } })
      fireEvent.click(screen.getByRole('button', { name: 'Apply' }))
      expect(await screen.findByText('₹500, including ₹76.27 GST.')).toBeInTheDocument()
      expect(screen.getByText('Coupon START50: −₹500')).toBeInTheDocument()
      expect(vi.mocked(fetch).mock.calls.find(([, init]) => init?.method === 'POST')?.[1]?.body).toBe(JSON.stringify({ code: 'START50', from: 'your_site' }))

      m.pay.mockResolvedValueOnce(building)
      fireEvent.click(screen.getByRole('button', { name: 'Pay ₹500 and build' }))
      expect(await screen.findByText('The build')).toBeInTheDocument()
      expect(m.pay).toHaveBeenLastCalledWith('ai', expect.objectContaining({ total: 500 }))
    })

    it('free with it: said on the choice too, no word of paying, and one press builds the site', async () => {
      m.get.mockResolvedValue(less(1000, 0))
      draw()
      expect(await screen.findByText(/yours for ₹1,000 as a welcome gift\. Coupon START50: −₹1,000$/)).toBeInTheDocument()
      await toPayment()
      expect(screen.getByText('With your coupon there is nothing to pay.')).toBeInTheDocument()
      expect(screen.queryByText(/As soon as you pay/)).toBeNull()
      m.pay.mockResolvedValueOnce(building)
      fireEvent.click(screen.getByRole('button', { name: 'Build my site for free' }))
      expect(await screen.findByText('The build')).toBeInTheDocument()
      expect(m.pay).toHaveBeenLastCalledWith('ai', expect.objectContaining({ total: 0 }))
    })

    it('come by a link while the payment is open: the price is read once more, not twice', async () => {
      m.get.mockResolvedValueOnce(unpaid)
      draw()
      await toPayment()
      m.get.mockResolvedValue(less(500, 76.27))
      act(() => couponsChanged())
      expect(await screen.findByRole('button', { name: 'Pay ₹500 and build' })).toBeEnabled()
      expect(m.get).toHaveBeenCalledTimes(2)
    })

    it('used in another tab meanwhile: the new price is shown, and nothing is paid until the owner presses again', async () => {
      m.get.mockResolvedValueOnce(less(500, 76.27))
      draw()
      await toPayment()
      m.pay.mockRejectedValueOnce(new StudioError('The price has changed.', 409, 'price_changed'))
      m.get.mockResolvedValue(unpaid)
      fireEvent.click(screen.getByRole('button', { name: 'Pay ₹500 and build' }))
      expect(await screen.findByRole('alert')).toHaveTextContent('The price is now ₹1,000. Press the button again to go ahead.')
      expect(screen.getByRole('button', { name: 'Pay ₹1,000 and build' })).toBeEnabled()
      expect(screen.queryByText(/Coupon START50/)).toBeNull()
      expect(m.pay).toHaveBeenCalledTimes(1)
    })
  })

  it('goes straight to a running build, and does not call a generation free beside one paid for', async () => {
    m.get.mockResolvedValue(building)
    draw()
    expect(await screen.findByText('The build')).toBeInTheDocument()
    await waitFor(() => expect(scrolled).toHaveBeenCalled())
    expect(scrolled.mock.contexts[0]).toContainElement(screen.getByText('The build'))
    expect(screen.queryByText(/generation is free/)).toBeNull()
  })

  it('stays where it is while nothing is being built', async () => {
    m.get.mockResolvedValue(unpaid)
    draw()
    await screen.findByText(/Worth ₹2,000/)
    await new Promise(r => setTimeout(r, 30))
    expect(scrolled).not.toHaveBeenCalled()
  })
})
