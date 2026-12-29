import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { priceText } from '@controller/lib/showcase-custom/price-text'
import type { CustomView, CustomWishes, Price } from '@controller/lib/showcase-custom/types'

// The owner's custom design from the wishes to the design being made: the call's wishes filled in, the questions one
// after the other, "this is what we will make" with the price in the wallet's currency, paying it, a wallet too low or
// a price that changed, no price at all, the page looking again by itself while the design is made, and a failed one
// paid back (a note that can be closed).

const m = vi.hoisted(() => ({ showToast: vi.fn(), confirm: vi.fn(), refresh: vi.fn(), upload: vi.fn() }))
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: m.showToast }) }))
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => m.confirm }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: m.refresh }) }))
vi.mock('@controller/app/(ecom)/ecom/onboard/showcase/_builder/useShowcaseDetails', () => ({ uploadShowcaseImage: m.upload }))

import CustomDesign from '@controller/app/(ecom)/ecom/dashboard/showcase/[siteId]/custom/CustomDesign'
import WishesSummary from '@controller/app/(ecom)/ecom/dashboard/showcase/[siteId]/custom/WishesSummary'
import Problem from '@controller/app/(ecom)/ecom/dashboard/showcase/[siteId]/custom/Problem'
import Working from '@controller/app/(ecom)/ecom/dashboard/showcase/[siteId]/custom/Working'

const P = (amount: number, currency = 'INR'): Price => ({ amount, currency })
const money = (amount: number, currency = 'INR') => priceText(P(amount, currency), 'en')
const EMPTY: CustomWishes = { text: '', looks: [], colours: [], likes: [], must: '', mustNot: '', photos: [] }
const CALL = { ...EMPTY, text: 'Warm, and quick to book a table' }
const SAVED: CustomWishes = { text: 'More bookings from people nearby', looks: ['minimalist'], colours: [], likes: ['https://example.com/menu'], must: 'Opening hours', mustNot: '', photos: [] }
const view = (o: Partial<CustomView> = {}): CustomView => ({
  id: 'd1', stage: 'wishes', working: false, wishes: EMPTY, price: P(199), paid: null, refunded: false, openings: [], chosen: null,
  changesLeft: 1, changes: [], live: null, look: null, code: null, createdAt: '2026-12-29T09:00:00.000Z', readyAt: null, ...o,
})
const answer = (body: object, status = 200) => ({ ok: status < 400, status, json: async () => body })
const page = (initial: CustomView | null, price: Price | null = P(199)) =>
  render(<CustomDesign siteId="s1" tenantSlug="werkbank" siteName="Werkbank Café" initial={initial} callWishes={CALL} price={price} nowUrl={null} />)
const bodies = (f: ReturnType<typeof vi.fn>) => f.mock.calls.filter(([, init]) => init?.method === 'POST').map(([, init]) => JSON.parse(init.body))
const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement | HTMLTextAreaElement
const next = () => fireEvent.click(screen.getByRole('button', { name: 'Next' }))
// Through every question as it stands, to "this is what we will make".
const allQuestions = () => {
  for (let i = 0; i < 6; i++) next()
}

let fetchMock: ReturnType<typeof vi.fn>
beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  m.confirm.mockResolvedValue(true)
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('CustomDesign: wishes and paying', () => {
  it('starts from the call, asks one question after the other, then shows what we will make', async () => {
    fetchMock
      .mockResolvedValueOnce(answer({ design: view({ wishes: CALL }), price: P(199) }))
      .mockResolvedValueOnce(answer({ design: view({ wishes: SAVED }), price: P(199) }))
    page(null)
    expect(screen.getByText('We filled in what you told us on the call. Change anything you like.')).toBeTruthy()
    expect(screen.getByText('Question 1 of 6')).toBeTruthy()
    expect(field('What should the site bring you?').value).toBe('Warm, and quick to book a table')

    fireEvent.change(field('What should the site bring you?'), { target: { value: 'ab' } })
    next()
    expect(screen.getByRole('alert').textContent).toBe('Tell us in a few words what the site should bring you.')
    expect(field('What should the site bring you?').getAttribute('aria-invalid')).toBe('true')
    fireEvent.change(field('What should the site bring you?'), { target: { value: ' More bookings from people nearby ' } })
    next()
    expect(screen.getByText('Question 2 of 6')).toBeTruthy()
    fireEvent.click(screen.getByText('Minimalist').closest('button')!)
    next()
    next()
    fireEvent.change(field('Site you like 1'), { target: { value: 'not a site' } })
    next()
    expect(screen.getByText('Question 4 of 6')).toBeTruthy()
    expect(screen.getByRole('alert').textContent).toBe('Give the full address of a public site, starting with https://.')
    fireEvent.change(field('Site you like 1'), { target: { value: 'example.com/menu' } })
    next()
    fireEvent.change(field('What must be on it'), { target: { value: 'Opening hours ' } })
    next()
    expect(screen.getByText('Question 6 of 6')).toBeTruthy()
    expect(fetchMock).not.toHaveBeenCalled()

    next()
    await screen.findByText('This is what we will make')
    expect(bodies(fetchMock)).toEqual([{ action: 'start' }, { action: 'wishes', wishes: SAVED }])
    expect(fetchMock.mock.calls[0][0]).toBe('/api/ecom/showcase/s1/custom?tenant=werkbank')
    for (const text of ['More bookings from people nearby', 'Minimalist', 'example.com', 'Opening hours', money(199)]) expect(screen.getByText(text)).toBeTruthy()
    expect(screen.getByText('Your site stays as it is until you use the new design.')).toBeTruthy()
    expect(screen.getByRole('button', { name: `Pay ${money(199)} and start` })).toBeTruthy()
    // Saved: what was typed is no longer kept aside in the browser.
    expect(localStorage.getItem('showcase-custom:wishes:s1')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Change my wishes' }))
    expect(field('What should the site bring you?').value).toBe('More bookings from people nearby')
  })

  it('pays the price shown, in its currency, then shows the two openings being made', async () => {
    fetchMock
      .mockResolvedValueOnce(answer({ design: view({ wishes: SAVED }), price: P(199) }))
      .mockResolvedValueOnce(answer({ design: view({ stage: 'openings', working: true, wishes: SAVED, paid: P(199) }), price: P(199) }))
    page(view({ wishes: SAVED }))
    expect(screen.queryByText(/We filled in what you told us/)).toBeNull()
    allQuestions()
    fireEvent.click(await screen.findByRole('button', { name: `Pay ${money(199)} and start` }))
    await screen.findByText('We are making two openings for you')
    expect(bodies(fetchMock)).toEqual([{ action: 'wishes', wishes: SAVED }, { action: 'confirm', price: { amount: 199, currency: 'INR' } }])
    expect(screen.getByText('Your site stays as it is while we work.')).toBeTruthy()
    expect(screen.getByText(/You can close this page: your design keeps being made\./)).toBeTruthy()
    expect(screen.getByText('Two openings').closest('li')!.getAttribute('aria-current')).toBe('step')
  })

  it('a wallet too low says by how much in its currency, and a changed price is the one paid next', async () => {
    const abroad = (o: Partial<CustomView> = {}) => view({ wishes: SAVED, price: P(25, 'EUR'), ...o })
    fetchMock
      .mockResolvedValueOnce(answer({ design: abroad(), price: P(25, 'EUR') }))
      .mockResolvedValueOnce(answer({ code: 'wallet_low', balance: P(4, 'EUR'), needed: P(21, 'EUR'), price: P(25, 'EUR'), topUpUrl: '/dashboard/wallet?tenant=werkbank', design: abroad() }, 402))
      .mockResolvedValueOnce(answer({ code: 'price_changed', design: abroad(), price: P(29, 'EUR') }, 409))
      .mockResolvedValueOnce(answer({ design: abroad({ stage: 'openings', working: true, price: P(29, 'EUR'), paid: P(29, 'EUR') }), price: P(29, 'EUR') }))
    page(abroad(), P(25, 'EUR'))
    allQuestions()
    fireEvent.click(await screen.findByRole('button', { name: `Pay ${money(25, 'EUR')} and start` }))
    expect((await screen.findByRole('alert')).textContent).toContain(`Your wallet has ${money(4, 'EUR')}. Add ${money(21, 'EUR')} to start.`)
    expect(screen.getByRole('link', { name: /Add money/ }).getAttribute('href')).toBe('/dashboard/wallet?tenant=werkbank')
    fireEvent.click(screen.getByRole('button', { name: `Pay ${money(25, 'EUR')} and start` }))
    await screen.findByText('The price has changed. Look at it again before you pay.')
    fireEvent.click(screen.getByRole('button', { name: `Pay ${money(29, 'EUR')} and start` }))
    await screen.findByText('We are making two openings for you')
    expect(bodies(fetchMock).slice(1).map(b => b.price)).toEqual([{ amount: 25, currency: 'EUR' }, { amount: 25, currency: 'EUR' }, { amount: 29, currency: 'EUR' }])
  })

  it('without a price in the wallet\'s currency there is nothing to pay, and the wishes are kept', async () => {
    fetchMock.mockResolvedValueOnce(answer({ design: view({ wishes: SAVED, price: null }), price: null }))
    page(view({ wishes: SAVED, price: null }), null)
    allQuestions()
    expect(await screen.findByText("This design can't be ordered in your wallet's currency yet. Your wishes are kept.")).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^Pay / })).toBeNull()
    expect(screen.getByRole('button', { name: 'Change my wishes' })).toBeTruthy()
  })

  it('says something went wrong when the step does not get through', async () => {
    fetchMock.mockResolvedValueOnce(answer({ design: view({ wishes: SAVED }), price: P(199) })).mockRejectedValueOnce(new Error('offline'))
    page(view({ wishes: SAVED }))
    allQuestions()
    fireEvent.click(await screen.findByRole('button', { name: `Pay ${money(199)} and start` }))
    expect((await screen.findByRole('alert')).textContent).toBe('Something went wrong. Try again.')
  })

  it('a save that does not get through keeps the wishes in the browser and says why above the buttons', async () => {
    fetchMock.mockResolvedValueOnce(answer({ code: 'busy', design: view({ wishes: SAVED }) }, 409))
    page(view({ wishes: SAVED }))
    allQuestions()
    expect((await screen.findByRole('alert')).textContent).toBe('Your design is being worked on right now. Try again in a moment.')
    const bar = document.querySelector('[data-step-bar]')!
    expect(screen.getByRole('alert').compareDocumentPosition(bar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByText('Question 6 of 6')).toBeTruthy()
    expect(JSON.parse(localStorage.getItem('showcase-custom:wishes:s1')!)).toMatchObject({ step: 5, wishes: { text: SAVED.text } })
  })

  it('looks again by itself while the design is being made', async () => {
    vi.useFakeTimers()
    fetchMock.mockResolvedValue(answer({ design: view({ stage: 'checking', working: true, chosen: 0 }), price: P(199) }))
    page(view({ stage: 'building', working: true, chosen: 0 }))
    expect(screen.getByText('We are making the whole page')).toBeTruthy()
    await act(() => vi.advanceTimersByTimeAsync(8_000))
    vi.useRealTimers()
    await screen.findByText('We are checking how it looks on phones and computers')
    expect(fetchMock).toHaveBeenCalledWith('/api/ecom/showcase/s1/custom?tenant=werkbank', { cache: 'no-store' })
  })

  it('a failed design says it was paid back, and the owner can start again from the call', async () => {
    fetchMock
      .mockResolvedValueOnce(answer({ design: view({ wishes: CALL }), price: P(199) }))
      .mockResolvedValueOnce(answer({ design: view({ wishes: CALL }), price: P(199) }))
    page(view({ stage: 'failed', paid: P(199), refunded: true, wishes: SAVED }))
    expect(screen.getByText(`We could not make your last design. The ${money(199)} you paid is back in your wallet.`)).toBeTruthy()
    expect(field('What should the site bring you?').value).toBe('Warm, and quick to book a table')
    allQuestions()
    await screen.findByText('This is what we will make')
    expect(bodies(fetchMock).map(b => b.action)).toEqual(['start', 'wishes'])
  })

  it('a failed design nothing was paid for says so, in a note that closes and stays closed', () => {
    const text = 'We could not make your last design. Nothing was charged.'
    const { unmount } = page(view({ id: 'd-failed', stage: 'failed' }))
    const note = screen.getByText(text).closest('[role="note"]') as HTMLElement
    fireEvent.click(note.querySelector('button[aria-label="Close"]')!)
    expect(screen.queryByText(text)).toBeNull()
    unmount()
    page(view({ id: 'd-failed', stage: 'failed' }))
    expect(screen.queryByText(text)).toBeNull()
    expect(localStorage.getItem('showcase-custom:note:custom-failed:d-failed')).toBe('1')
  })
})

describe('the parts on their own', () => {
  it('WishesSummary leaves out what was not asked for and says we choose the rest', () => {
    const onPay = vi.fn()
    render(<WishesSummary wishes={{ ...EMPTY, text: 'More bookings', photos: ['https://cdn.example.test/a.jpg'] }} price={P(199)} busy={false} problem={null} onEdit={vi.fn()} onPay={onPay} />)
    expect(screen.getAllByText('We choose')).toHaveLength(2)
    expect(screen.queryByText('Sites you like')).toBeNull()
    expect(screen.getByText('1 photo')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: `Pay ${money(199)} and start` }))
    expect(onPay).toHaveBeenCalled()
  })

  it('WishesSummary without a price has nothing to pay, and says why once', () => {
    render(<WishesSummary wishes={{ ...EMPTY, text: 'More bookings' }} price={null} busy={false} problem={{ ok: false, status: 409, code: 'no_price' }} onEdit={vi.fn()} onPay={vi.fn()} />)
    expect(screen.getAllByText("This design can't be ordered in your wallet's currency yet. Your wishes are kept.")).toHaveLength(1)
    expect(screen.queryByRole('button', { name: /^Pay / })).toBeNull()
  })

  it('Problem words the codes it knows, and any other as something gone wrong', () => {
    const { rerender, container } = render(<Problem answer={{ ok: false, status: 409, code: 'changes_used' }} />)
    expect(screen.getByRole('alert').textContent).toBe('You have used the included round of changes.')
    rerender(<Problem answer={{ ok: false, status: 500, code: 'database_down' }} />)
    expect(screen.getByRole('alert').textContent).toBe('Something went wrong. Try again.')
    rerender(<Problem answer={{ ok: true, status: 200 }} />)
    expect(container.innerHTML).toBe('')
  })

  it('Problem: a store without a wallet of its own is short of the whole price', () => {
    render(<Problem answer={{ ok: false, status: 402, code: 'wallet_low', price: P(199), topUpUrl: null }} />)
    expect(screen.getByRole('alert').textContent).toContain(`Your wallet has ${money(0)}. Add ${money(199)} to start.`)
    expect(screen.getByRole('link', { name: /Add money/ }).getAttribute('href')).toBe('/dashboard/wallet')
  })

  it('Working says the page may be closed, promises no message, and has no steps while changes are made', () => {
    const { rerender } = render(<Working stage="openings" code="ai_down" />)
    expect(screen.getByText('Our design service is slow right now. We keep trying, and nothing more is charged.')).toBeTruthy()
    expect(screen.getByRole('status').textContent).toContain('You can close this page: your design keeps being made.')
    expect(screen.getByRole('status').textContent).not.toMatch(/mail|WhatsApp/i)
    rerender(<Working stage="changing" code="retrying" />)
    expect(screen.getByText('We are making your changes')).toBeTruthy()
    expect(screen.getByText('That took longer than it should. We are trying again, and nothing more is charged.')).toBeTruthy()
    expect(screen.queryByRole('list')).toBeNull()
  })
})
