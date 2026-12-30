import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

vi.mock('@/components/i18n/LocaleLink', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))

import BankTransferCard from '@/components/payments/BankTransferCard'
import BankTransferClient from '@/components/payments/BankTransferClient'

const view = {
  order: { id: 'o1', number: 'ORD-55', total: 1234.5, status: 'pending', paymentStatus: 'pending' },
  bank: { holder: 'Jeffi Traders', accountNumber: '50100123456789', ifsc: 'HDFC0000123', bankName: 'HDFC Bank', branch: 'Nagercoil', instructions: 'Use NEFT or IMPS.' },
  proof: null as null | Record<string, unknown>,
  canSubmit: true,
  limits: { files: 5, bytes: 9 * 1024 * 1024 },
}
const sent = { status: 'pending', utr: 'UTR123456789', amount: 1234.5, paidOn: '2026-12-01', rejectReason: null, files: 1, submittedAt: '2026-12-01T10:00:00Z' }
const json = (ok: boolean, body: unknown) => ({ ok, json: async () => body })
const fetchMock = vi.fn()

const screenFor = () => <BankTransferClient orderId="o1" orderHref="/account/orders/o1" />

describe('BankTransferClient', () => {
  beforeEach(() => {
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => vi.useRealTimers())

  it('shows the account, the amount and the order number, then sends the proof', async () => {
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) => (init?.method === 'POST' ? json(true, { success: true }) : json(true, view)))
    render(screenFor())
    expect(await screen.findByText('50100123456789')).toBeTruthy()
    expect(screen.getByText('HDFC0000123')).toBeTruthy()
    expect(screen.getByText('Use NEFT or IMPS.')).toBeTruthy()
    expect(screen.getAllByText('ORD-55').length).toBeGreaterThan(0)

    fireEvent.change(screen.getByLabelText('Add files'), { target: { files: [new File(['x'], 'receipt.pdf', { type: 'application/pdf' })] } })
    fireEvent.change(screen.getByLabelText('UTR / reference number'), { target: { value: 'UTR 1234 56789' } })
    fireEvent.click(screen.getByRole('button', { name: 'Submit proof' }))

    await waitFor(() => expect(fetchMock.mock.calls.some(c => c[1]?.method === 'POST')).toBe(true))
    const [url, init] = fetchMock.mock.calls.find(c => c[1]?.method === 'POST')!
    expect(url).toBe('/api/orders/o1/bank-transfer')
    const body = init.body as FormData
    expect(body.get('utr')).toBe('UTR123456789')
    expect(body.get('amount')).toBe('1234.50')
    expect(body.getAll('files')).toHaveLength(1)
  })

  it('takes an amount with a comma', async () => {
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) => (init?.method === 'POST' ? json(true, { success: true }) : json(true, view)))
    render(screenFor())
    const field = (await screen.findByLabelText('Amount transferred')) as HTMLInputElement
    expect(field.value).toBe('1234.50')
    fireEvent.change(screen.getByLabelText('Add files'), { target: { files: [new File(['x'], 'receipt.pdf', { type: 'application/pdf' })] } })
    fireEvent.change(screen.getByLabelText('UTR / reference number'), { target: { value: 'UTR123456789' } })
    fireEvent.change(field, { target: { value: '1.234' } })
    fireEvent.click(screen.getByRole('button', { name: 'Submit proof' }))
    expect((await screen.findByRole('alert')).textContent).toBe('Enter the amount you transferred.')
    fireEvent.change(field, { target: { value: '1,234.50' } })
    fireEvent.click(screen.getByRole('button', { name: 'Submit proof' }))
    await waitFor(() => expect(fetchMock.mock.calls.some(c => c[1]?.method === 'POST')).toBe(true))
    expect((fetchMock.mock.calls.find(c => c[1]?.method === 'POST')![1].body as FormData).get('amount')).toBe('1234.50')
  })

  it("sends the day picked, the store's today at the latest", async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-14T20:00:00Z') }) // the 15th in India
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) => (init?.method === 'POST' ? json(true, { success: true }) : json(true, view)))
    render(screenFor())
    fireEvent.click(await screen.findByRole('button', { name: 'Date of transfer' }))
    const day = (date: string) => document.querySelector<HTMLButtonElement>(`[data-day="${date}"]`)!
    expect([day('2026-12-15').disabled, day('2026-12-16').disabled]).toEqual([false, true])
    fireEvent.click(day('2026-12-10'))
    fireEvent.change(screen.getByLabelText('Add files'), { target: { files: [new File(['x'], 'receipt.pdf', { type: 'application/pdf' })] } })
    fireEvent.change(screen.getByLabelText('UTR / reference number'), { target: { value: 'UTR123456789' } })
    fireEvent.click(screen.getByRole('button', { name: 'Submit proof' }))
    await waitFor(() => expect(fetchMock.mock.calls.some(c => c[1]?.method === 'POST')).toBe(true))
    expect((fetchMock.mock.calls.find(c => c[1]?.method === 'POST')![1].body as FormData).get('paidOn')).toBe('2026-12-10')
  })

  it('asks for a file before sending', async () => {
    fetchMock.mockResolvedValue(json(true, view))
    render(screenFor())
    fireEvent.click(await screen.findByRole('button', { name: 'Submit proof' }))
    expect((await screen.findByRole('alert')).textContent).toContain('Add between 1 and 5 files.')
    expect(fetchMock.mock.calls.some(c => c[1]?.method === 'POST')).toBe(false)
  })

  it('shows a proof that is being checked instead of the form', async () => {
    fetchMock.mockResolvedValue(json(true, { ...view, canSubmit: false, proof: sent }))
    render(screenFor())
    expect(await screen.findByText('We are checking your payment')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Submit proof' })).toBeNull()
  })

  it('shows why a proof was rejected and takes a new one', async () => {
    fetchMock.mockResolvedValue(json(true, { ...view, proof: { ...sent, status: 'rejected', rejectReason: 'Amount is short' } }))
    render(screenFor())
    expect(await screen.findByText('Reason: Amount is short')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Submit proof' })).toBeTruthy()
  })
})

describe('BankTransferCard', () => {
  beforeEach(() => {
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
  })

  it('links to the proof screen while the proof is owed', async () => {
    fetchMock.mockResolvedValue(json(true, view))
    render(<BankTransferCard orderId="o1" href="/pay/bank/o1" />)
    expect((await screen.findByRole('link', { name: 'Send payment proof' })).getAttribute('href')).toBe('/pay/bank/o1')
  })

  it('lets its button grow with its words on phones, so a label in two lines stays inside', async () => {
    fetchMock.mockResolvedValue(json(true, view))
    render(<BankTransferCard orderId="o1" href="/pay/bank/o1" />)
    const classes = (await screen.findByRole('link', { name: 'Send payment proof' })).className.split(/\s+/)
    expect(classes).toEqual(expect.arrayContaining(['max-md:min-h-control', 'max-md:leading-tight', 'max-md:text-center']))
    expect(classes).not.toContain('max-md:h-control')
  })

  it('renders nothing for an order not paid by bank transfer', async () => {
    fetchMock.mockResolvedValue(json(false, { error: 'This order is not paid by bank transfer.' }))
    const { container } = render(<BankTransferCard orderId="o1" href="/pay/bank/o1" />)
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(container.innerHTML).toBe('')
  })
})
