import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { formatPlatformMoney } from '@/hooks/usePlatformMoney'
import type { CustomView, CustomWishes } from '@controller/lib/showcase-custom/types'

// The owner's custom design from the wishes to the design being made: the call's wishes filled in, one sentence
// asked for, the pages they like checked, "this is what we will make" with the price, paying it, a wallet too low or
// a price that changed, the page looking again by itself while the design is made, and a failed one paid back.

const m = vi.hoisted(() => ({ showToast: vi.fn(), confirm: vi.fn(), refresh: vi.fn(), upload: vi.fn() }))
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: m.showToast }) }))
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => m.confirm }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: m.refresh }) }))
vi.mock('@controller/app/(ecom)/ecom/onboard/showcase/_builder/useShowcaseDetails', () => ({ uploadShowcaseImage: m.upload }))

import CustomDesign from '@controller/app/(ecom)/ecom/dashboard/showcase/[siteId]/custom/CustomDesign'
import WishesForm from '@controller/app/(ecom)/ecom/dashboard/showcase/[siteId]/custom/WishesForm'
import WishesSummary from '@controller/app/(ecom)/ecom/dashboard/showcase/[siteId]/custom/WishesSummary'
import Problem from '@controller/app/(ecom)/ecom/dashboard/showcase/[siteId]/custom/Problem'
import Working from '@controller/app/(ecom)/ecom/dashboard/showcase/[siteId]/custom/Working'

const rs = (n: number, d = 0) => formatPlatformMoney(n, { fractionDigits: d, locale: 'en' })
const EMPTY: CustomWishes = { text: '', looks: [], colours: [], likes: [], must: '', mustNot: '', photos: [] }
const CALL = { ...EMPTY, text: 'Warm, and quick to book a table' }
const SAVED: CustomWishes = { text: 'More bookings from people nearby', looks: ['minimalist'], colours: [], likes: ['https://example.com/menu'], must: 'Opening hours', mustNot: '', photos: [] }
const view = (o: Partial<CustomView> = {}): CustomView => ({
  id: 'd1', stage: 'wishes', working: false, wishes: EMPTY, priceInr: 199, paidInr: 0, refunded: false, openings: [], chosen: null,
  changesLeft: 1, changes: [], live: null, look: null, code: null, createdAt: '2026-12-29T09:00:00.000Z', readyAt: null, ...o,
})
const answer = (body: object, status = 200) => ({ ok: status < 400, status, json: async () => body })
const page = (initial: CustomView | null) =>
  render(<CustomDesign siteId="s1" tenantSlug="werkbank" siteName="Werkbank Café" initial={initial} callWishes={CALL} priceInr={199} nowUrl={null} />)
const bodies = (f: ReturnType<typeof vi.fn>) => f.mock.calls.filter(([, init]) => init?.method === 'POST').map(([, init]) => JSON.parse(init.body))
const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement | HTMLTextAreaElement
const next = () => fireEvent.click(screen.getByRole('button', { name: /Next/ }))

let fetchMock: ReturnType<typeof vi.fn>
beforeEach(() => {
  vi.clearAllMocks()
  m.confirm.mockResolvedValue(true)
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('CustomDesign: wishes and paying', () => {
  it('starts from the call, asks for one sentence and real addresses, then shows what we will make', async () => {
    fetchMock
      .mockResolvedValueOnce(answer({ design: view({ wishes: CALL }), priceInr: 199 }))
      .mockResolvedValueOnce(answer({ design: view({ wishes: SAVED }), priceInr: 199 }))
    page(null)
    expect(screen.getByText('We filled in what you told us on the call. Change anything you like.')).toBeTruthy()
    expect(field('What should the site bring you?').value).toBe('Warm, and quick to book a table')

    fireEvent.change(field('What should the site bring you?'), { target: { value: 'ab' } })
    next()
    expect(screen.getByRole('alert').textContent).toBe('Tell us in a few words what the site should bring you.')
    fireEvent.change(field('What should the site bring you?'), { target: { value: ' More bookings from people nearby ' } })
    fireEvent.change(field('Site you like 1'), { target: { value: 'not a site' } })
    next()
    expect(screen.getByRole('alert').textContent).toBe('Give the full address of a public site, starting with https://.')
    expect(fetchMock).not.toHaveBeenCalled()

    fireEvent.change(field('Site you like 1'), { target: { value: 'example.com/menu' } })
    fireEvent.click(screen.getByText('Minimalist').closest('button')!)
    fireEvent.change(field('What must be on it'), { target: { value: 'Opening hours ' } })
    next()
    await screen.findByText('This is what we will make')
    expect(bodies(fetchMock)).toEqual([{ action: 'start' }, { action: 'wishes', wishes: SAVED }])
    expect(fetchMock.mock.calls[0][0]).toBe('/api/ecom/showcase/s1/custom?tenant=werkbank')
    for (const text of ['More bookings from people nearby', 'Minimalist', 'example.com', 'Opening hours', rs(199)]) expect(screen.getByText(text)).toBeTruthy()
    expect(screen.getByText('Your site stays as it is until you use the new design.')).toBeTruthy()
    expect(screen.getByRole('button', { name: `Pay ${rs(199)} and start` })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /Change my wishes/ }))
    expect(field('What should the site bring you?').value).toBe('More bookings from people nearby')
  })

  it('pays the price shown, then shows the two openings being made', async () => {
    fetchMock
      .mockResolvedValueOnce(answer({ design: view({ wishes: SAVED }), priceInr: 199 }))
      .mockResolvedValueOnce(answer({ design: view({ stage: 'openings', working: true, wishes: SAVED, paidInr: 199 }), priceInr: 199 }))
    page(view({ wishes: SAVED }))
    expect(screen.queryByText(/We filled in what you told us/)).toBeNull()
    next()
    fireEvent.click(await screen.findByRole('button', { name: `Pay ${rs(199)} and start` }))
    await screen.findByText('We are making two openings for you')
    expect(bodies(fetchMock)).toEqual([{ action: 'wishes', wishes: SAVED }, { action: 'confirm', priceInr: 199 }])
    expect(screen.getByText('Your site stays as it is while we work.')).toBeTruthy()
    expect(screen.getByText('Two openings').closest('li')!.getAttribute('aria-current')).toBe('step')
  })

  it('a wallet too low says by how much, and a changed price is the one paid next', async () => {
    fetchMock
      .mockResolvedValueOnce(answer({ design: view({ wishes: SAVED }), priceInr: 199 }))
      .mockResolvedValueOnce(answer({ code: 'wallet_low', balanceInr: 40, neededInr: 159, topUpUrl: '/dashboard/wallet?tenant=werkbank', design: view({ wishes: SAVED }), priceInr: 199 }, 402))
      .mockResolvedValueOnce(answer({ code: 'price_changed', design: view({ wishes: SAVED }), priceInr: 249 }, 409))
    page(view({ wishes: SAVED }))
    next()
    fireEvent.click(await screen.findByRole('button', { name: `Pay ${rs(199)} and start` }))
    expect((await screen.findByRole('alert')).textContent).toContain(`Your wallet has ${rs(40, 2)}. Add ${rs(159, 2)} to start.`)
    expect(screen.getByRole('link', { name: /Add money/ }).getAttribute('href')).toBe('/dashboard/wallet?tenant=werkbank')
    fireEvent.click(screen.getByRole('button', { name: `Pay ${rs(199)} and start` }))
    await screen.findByText('The price has changed. Look at it again before you pay.')
    expect(screen.getByRole('button', { name: `Pay ${rs(249)} and start` })).toBeTruthy()
  })

  it('says something went wrong when the step does not get through', async () => {
    fetchMock.mockResolvedValueOnce(answer({ design: view({ wishes: SAVED }), priceInr: 199 })).mockRejectedValueOnce(new Error('offline'))
    page(view({ wishes: SAVED }))
    next()
    fireEvent.click(await screen.findByRole('button', { name: `Pay ${rs(199)} and start` }))
    expect((await screen.findByRole('alert')).textContent).toBe('Something went wrong. Try again.')
  })

  it('looks again by itself while the design is being made', async () => {
    vi.useFakeTimers()
    fetchMock.mockResolvedValue(answer({ design: view({ stage: 'checking', working: true, chosen: 0 }), priceInr: 199 }))
    page(view({ stage: 'building', working: true, chosen: 0 }))
    expect(screen.getByText('We are making the whole page')).toBeTruthy()
    await act(() => vi.advanceTimersByTimeAsync(8_000))
    vi.useRealTimers()
    await screen.findByText('We are checking how it looks on phones and computers')
    expect(fetchMock).toHaveBeenCalledWith('/api/ecom/showcase/s1/custom?tenant=werkbank', { cache: 'no-store' })
  })

  it('a failed design says it was paid back, and the owner can start again from the call', async () => {
    fetchMock
      .mockResolvedValueOnce(answer({ design: view({ wishes: CALL }), priceInr: 199 }))
      .mockResolvedValueOnce(answer({ design: view({ wishes: CALL }), priceInr: 199 }))
    page(view({ stage: 'failed', paidInr: 199, refunded: true, wishes: SAVED }))
    expect(screen.getByText(`We could not make your last design. The ${rs(199)} you paid is back in your wallet.`)).toBeTruthy()
    expect(field('What should the site bring you?').value).toBe('Warm, and quick to book a table')
    next()
    await screen.findByText('This is what we will make')
    expect(bodies(fetchMock).map(b => b.action)).toEqual(['start', 'wishes'])
  })

  it('a failed design nothing was paid for says so', () => {
    page(view({ stage: 'failed' }))
    expect(screen.getByText('We could not make your last design. Nothing was charged.')).toBeTruthy()
  })
})

describe('WishesForm', () => {
  const form = (onNext = vi.fn()) => (render(<WishesForm siteId="s1" siteName="Werkbank Café" initial={{ ...EMPTY, text: 'More bookings' }} fromCall={false} busy={false} onNext={onNext} />), onNext)

  it('takes up to two looks and three colours, and a colour of its own', () => {
    const onNext = form()
    const looks = ['Minimalist', 'Brutalist', 'Editorial'].map(n => screen.getByText(n).closest('button')!)
    looks.forEach(b => fireEvent.click(b))
    expect(looks.map(b => b.getAttribute('aria-pressed'))).toEqual(['true', 'true', 'false'])
    expect((looks[2] as HTMLButtonElement).disabled).toBe(true)
    for (const c of ['#1d4ed8', '#b91c1c']) fireEvent.click(screen.getByRole('button', { name: c }))
    fireEvent.change(screen.getByLabelText('Another colour'), { target: { value: '#123456' } })
    fireEvent.click(screen.getByRole('button', { name: '#15803d' }))
    expect(screen.getByRole('button', { name: '#15803d' }).getAttribute('aria-pressed')).toBe('false')
    expect(screen.getByText('#123456')).toBeTruthy()
    next()
    expect(onNext).toHaveBeenCalledWith(expect.objectContaining({ looks: ['minimalist', 'brutalist'], colours: ['#1d4ed8', '#b91c1c', '#123456'] }))
  })

  it('uploads photos to the picture store of the site, and says when one fails', async () => {
    m.upload.mockResolvedValueOnce('https://cdn.example.test/a.jpg').mockRejectedValueOnce(new Error('too big'))
    const onNext = form()
    const input = document.querySelector('input[type="file"]') as HTMLInputElement
    const files = [new File(['a'], 'a.jpg', { type: 'image/jpeg' }), new File(['b'], 'b.jpg', { type: 'image/jpeg' })]
    fireEvent.change(input, { target: { files } })
    expect((await screen.findByRole('alert')).textContent).toBe('A photo could not be uploaded. Try again or choose another one.')
    expect(m.upload).toHaveBeenCalledWith(files[0], 'work', 's1')
    await waitFor(() => expect(document.querySelectorAll('img[src="https://cdn.example.test/a.jpg"]').length).toBe(1))
    next()
    expect(onNext).toHaveBeenCalledWith(expect.objectContaining({ photos: ['https://cdn.example.test/a.jpg'] }))
  })
})

describe('the parts on their own', () => {
  it('WishesSummary leaves out what was not asked for and says we choose the rest', () => {
    const onPay = vi.fn()
    render(<WishesSummary wishes={{ ...EMPTY, text: 'More bookings', photos: ['https://cdn.example.test/a.jpg'] }} priceInr={199} busy={false} problem={null} onEdit={vi.fn()} onPay={onPay} />)
    expect(screen.getAllByText('We choose')).toHaveLength(2)
    expect(screen.queryByText('Sites you like')).toBeNull()
    expect(screen.getByText('1 photo')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: `Pay ${rs(199)} and start` }))
    expect(onPay).toHaveBeenCalled()
  })

  it('Problem words the codes it knows, and any other as something gone wrong', () => {
    const { rerender, container } = render(<Problem answer={{ ok: false, status: 409, code: 'changes_used' }} />)
    expect(screen.getByRole('alert').textContent).toBe('You have used the included round of changes.')
    rerender(<Problem answer={{ ok: false, status: 500, code: 'database_down' }} />)
    expect(screen.getByRole('alert').textContent).toBe('Something went wrong. Try again.')
    rerender(<Problem answer={{ ok: true, status: 200 }} />)
    expect(container.innerHTML).toBe('')
  })

  it('Working says a slow design service costs nothing more, and has no steps while changes are made', () => {
    const { rerender } = render(<Working stage="openings" code="ai_down" />)
    expect(screen.getByText('Our design service is slow right now. We keep trying, and nothing more is charged.')).toBeTruthy()
    rerender(<Working stage="changing" code="retrying" />)
    expect(screen.getByText('We are making your changes')).toBeTruthy()
    expect(screen.getByText('That took longer than it should. We are trying again, and nothing more is charged.')).toBeTruthy()
    expect(screen.queryByRole('list')).toBeNull()
  })
})
