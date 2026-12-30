import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { DeliverySpeedPicker, DeliveryPromise, useFastDelivery, type FastQuoteItem } from '@/components/shared/DeliverySpeed'

// 10:30 IST on 18 Dec 2026: the cut-off is 12:00 IST, the promise 21:00 IST the next day.
const NOW = new Date('2026-12-18T05:00:00.000Z')
const quote = { speed: 'next_day' as const, charge: 149, promiseAt: '2026-12-19T15:30:00.000Z', cutoffAt: '2026-12-18T06:30:00.000Z' }

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
})
afterEach(() => vi.useRealTimers())

describe('DeliverySpeedPicker', () => {
  it('shows standard and next-day options with the promise and the time left', () => {
    render(<DeliverySpeedPicker quote={quote} chosen={false} onChoose={() => {}} standardPrice="Free" standardHint="Tue, 22 Dec" />)
    expect(screen.getByText('Standard delivery')).toBeInTheDocument()
    expect(screen.getByText('Next-day delivery')).toBeInTheDocument()
    expect(screen.getByText(/Arrives tomorrow by 9:00/i)).toBeInTheDocument()
    expect(screen.getByText('Order within 1 h 30 min')).toBeInTheDocument()
    expect(screen.getByText('₹149')).toBeInTheDocument()
    expect(screen.getAllByRole('radio')[0]).toBeChecked()
  })

  it('reports the choice', () => {
    const onChoose = vi.fn()
    render(<DeliverySpeedPicker quote={{ ...quote, speed: 'same_day', promiseAt: '2026-12-18T15:30:00.000Z' }} chosen={false} onChoose={onChoose} standardPrice="₹60" />)
    expect(screen.getByText(/Arrives today by 9:00/i)).toBeInTheDocument()
    fireEvent.click(screen.getByText('Same-day delivery'))
    expect(onChoose).toHaveBeenCalledWith(true)
  })
})

describe('DeliveryPromise', () => {
  it('names the speed and the promised time', () => {
    render(<DeliveryPromise speed="next_day" promiseAt={quote.promiseAt} />)
    expect(screen.getByText(/^Next-day delivery: promised by .*19.*Dec/)).toBeInTheDocument()
  })

  it('renders nothing for a standard order', () => {
    const { container } = render(<DeliveryPromise speed="standard" promiseAt={quote.promiseAt} />)
    expect(container).toBeEmptyDOMElement()
  })
})

function Harness({ pin, items }: { pin: string; items: FastQuoteItem[] }) {
  const fast = useFastDelivery({ pin, items, isCod: false })
  return (
    <div>
      <span data-testid="charge">{fast.quote ? fast.quote.charge : 'none'}</span>
      <button onClick={() => fast.choose(true)}>pick</button>
      <span data-testid="chosen">{String(fast.chosen)}</span>
    </div>
  )
}

describe('useFastDelivery', () => {
  const items = [{ productId: '11111111-1111-4111-8111-111111111111', quantity: 2 }]

  it('asks for a quote and lets the customer pick it', async () => {
    const fetchMock = vi.fn<(...a: any[]) => any>().mockResolvedValue({ ok: true, json: async () => ({ available: true, ...quote }) })
    vi.stubGlobal('fetch', fetchMock)
    render(<Harness pin="492001" items={items} />)
    await waitFor(() => expect(screen.getByTestId('charge')).toHaveTextContent('149'))
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ destinationPin: '492001', cartItems: items, isCod: false })
    fireEvent.click(screen.getByText('pick'))
    expect(screen.getByTestId('chosen')).toHaveTextContent('true')
  })

  it('offers nothing when the quote is unavailable or the pincode is incomplete', async () => {
    const fetchMock = vi.fn<(...a: any[]) => any>().mockResolvedValue({ ok: true, json: async () => ({ available: false, reason: 'after_cutoff' }) })
    vi.stubGlobal('fetch', fetchMock)
    const { rerender } = render(<Harness pin="4920" items={items} />)
    expect(fetchMock).not.toHaveBeenCalled()
    rerender(<Harness pin="492001" items={items} />)
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    expect(screen.getByTestId('charge')).toHaveTextContent('none')
  })
})
