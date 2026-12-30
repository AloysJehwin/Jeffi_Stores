import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

vi.mock('@/components/i18n/LocaleLink', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
// The store's region and the page's language: India (no region yet) in English unless a test sets another.
const store = vi.hoisted(() => ({ region: undefined as Record<string, unknown> | undefined, locale: 'en' }))
vi.mock('next-intl', async () => ({ ...(await import('../helpers/next-intl')).client, useLocale: () => store.locale }))
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/contexts/StoreConfigContext')>()
  return { ...actual, useStoreConfig: () => ({ ...actual.useStoreConfig(), region: store.region as never }) }
})

import ManualPayCard from '@/components/payments/ManualPayCard'
import ManualPayClient from '@/components/payments/ManualPayClient'

const method = {
  id: 'pp1',
  type: 'paypal',
  name: 'PayPal (USD)',
  payee: { account: 'pay@shop.example' },
  link: 'https://paypal.me/shop',
  qrUrl: '',
  instructions: 'Send as goods and services.',
  requireReference: true,
  requireScreenshot: false,
}
const view = {
  order: { id: 'o1', number: 'ORD-77', total: 49.5, status: 'pending', paymentStatus: 'pending' },
  method,
  proof: null as null | Record<string, unknown>,
  canSubmit: true,
  limits: { files: 5, bytes: 9 * 1024 * 1024 },
}
const sent = { status: 'pending', reference: '9XK12345', amount: 49.5, paidOn: '2026-12-01', rejectReason: null, files: 0, submittedAt: '2026-12-01T10:00:00Z' }
const json = (ok: boolean, body: unknown) => ({ ok, json: async () => body })
const fetchMock = vi.fn()
const posts = () => fetchMock.mock.calls.filter(c => c[1]?.method === 'POST')

const screenFor = () => <ManualPayClient orderId="o1" orderHref="/account/orders/o1" />

describe('ManualPayClient', () => {
  beforeEach(() => {
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
    store.region = undefined
    store.locale = 'en'
  })
  afterEach(() => vi.useRealTimers())

  it('shows where to pay, then sends the transaction ID without a file', async () => {
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) => (init?.method === 'POST' ? json(true, { success: true }) : json(true, view)))
    render(screenFor())
    expect(await screen.findByText('pay@shop.example')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Open payment link' }).getAttribute('href')).toBe('https://paypal.me/shop')
    expect(screen.getByText('Send as goods and services.')).toBeTruthy()
    expect(screen.getAllByText('ORD-77').length).toBeGreaterThan(0)

    fireEvent.change(screen.getByLabelText('Transaction ID'), { target: { value: ' 9XK12345 ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send payment details' }))

    await waitFor(() => expect(posts()).toHaveLength(1))
    const [url, init] = posts()[0]
    expect(url).toBe('/api/orders/o1/manual-payment')
    const body = init.body as FormData
    expect(body.get('reference')).toBe('9XK12345')
    expect(body.get('amount')).toBe('49.50')
    expect(body.getAll('files')).toHaveLength(0)
  })

  it("shows the code made for the order and the reference the method's format takes", async () => {
    const sepa = { ...method, type: 'sepa', name: 'SEPA', payee: { holder: 'Shop GmbH', account: 'DE89370400440532013000' }, link: '', instructions: '' }
    const qr = { kind: 'epc', image: 'data:image/png;base64,iVBORw0KGgo=', hint: 'Scan it' }
    fetchMock.mockResolvedValue(json(true, { ...view, order: { ...view.order, number: 'ORD-77#1' }, method: sepa, qr, reference: 'ORD-771' }))
    render(screenFor())
    expect((await screen.findByAltText('QR code to pay with SEPA')).getAttribute('src')).toBe(qr.image)
    expect(screen.getByText('Scan it with your banking app: the amount is filled in.')).toBeTruthy()
    expect(screen.getByText('ORD-771')).toBeTruthy()
    expect(screen.queryByText('ORD-77#1')).toBeNull()
  })

  it('shows an IBAN in capitals in groups of four, as the owner typed it or not, and copies it without the spaces', async () => {
    const sepa = { ...method, type: 'sepa', name: 'SEPA', payee: { holder: 'Shop GmbH', account: 'de89 3704 0044 0532 0130 00' }, link: '', instructions: '' }
    fetchMock.mockResolvedValue(json(true, { ...view, method: sepa }))
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    render(screenFor())
    expect(await screen.findByText('DE89 3704 0044 0532 0130 00')).toBeTruthy()
    expect(screen.queryByText('de89 3704 0044 0532 0130 00')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Copy IBAN' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('DE89370400440532013000'))
  })

  it("lets the shopper copy a Pix code's text", async () => {
    const pix = { ...method, type: 'pix', name: 'Pix', payee: { account: '52998224725' }, link: '', instructions: '' }
    const text = '00020126330014br.gov.bcb.pix0111529982247255204000053039865406123.405802BR'
    fetchMock.mockResolvedValue(json(true, { ...view, method: pix, qr: { kind: 'pix', image: 'data:image/png;base64,iVBORw0KGgo=', hint: 'Scan it', copy: { label: 'Pix', text } } }))
    render(screenFor())
    expect(await screen.findByText('PIX copy and paste code')).toBeTruthy()
    expect(screen.getByText(`${text.slice(0, 24)}…`)).toBeTruthy()
  })

  it("sends and copies the amount in the order's currency's digits", async () => {
    const yen = { ...view, order: { ...view.order, total: 4950, currency: 'JPY' } }
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) => (init?.method === 'POST' ? json(true, { success: true }) : json(true, yen)))
    render(screenFor())
    expect(((await screen.findByLabelText('Amount paid')) as HTMLInputElement).value).toBe('4950')
    fireEvent.change(screen.getByLabelText('Transaction ID'), { target: { value: '9XK12345' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send payment details' }))
    await waitFor(() => expect(posts()).toHaveLength(1))
    expect((posts()[0][1].body as FormData).get('amount')).toBe('4950')
  })

  it('takes the amount as a German page writes it, comma and all, and fills the field that way', async () => {
    store.region = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'vat', fyStartMonth: 1, isIndia: false }
    store.locale = 'de'
    const euros = { ...view, order: { ...view.order, total: 1234.5, currency: 'EUR' } }
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) => (init?.method === 'POST' ? json(true, { success: true }) : json(true, euros)))
    const typed: [string, string | null][] = [['1234,50', '1234.50'], ['913,20', '913.20'], ['913.20', '913.20'], ['1.234,50', '1234.50'], ['1.234', '1234.00'], ['1,234', null], ['', null]]
    for (const [text, sent] of typed) {
      fetchMock.mockClear()
      const { unmount } = render(screenFor())
      const field = (await screen.findByLabelText('Amount paid')) as HTMLInputElement
      expect(field.value).toBe('1234,50')
      fireEvent.change(field, { target: { value: text } })
      fireEvent.change(screen.getByLabelText('Transaction ID'), { target: { value: '9XK12345' } })
      fireEvent.click(screen.getByRole('button', { name: 'Send payment details' }))
      if (sent) await waitFor(() => expect((posts()[0]?.[1].body as FormData)?.get('amount'), text).toBe(sent))
      else expect((await screen.findByRole('alert')).textContent, text).toBe('Enter the amount you transferred.')
      expect(posts(), text).toHaveLength(sent ? 1 : 0)
      unmount()
    }
  })

  it('sends the day picked, today at the latest', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-15T12:00:00Z') })
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) => (init?.method === 'POST' ? json(true, { success: true }) : json(true, view)))
    render(screenFor())
    fireEvent.click(await screen.findByRole('button', { name: 'Date paid' }))
    const day = (date: string) => document.querySelector<HTMLButtonElement>(`[data-day="${date}"]`)!
    expect([day('2026-12-15').disabled, day('2026-12-16').disabled]).toEqual([false, true])
    fireEvent.click(day('2026-12-10'))
    fireEvent.change(screen.getByLabelText('Transaction ID'), { target: { value: '9XK12345' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send payment details' }))
    await waitFor(() => expect(posts()).toHaveLength(1))
    expect((posts()[0][1].body as FormData).get('paidOn')).toBe('2026-12-10')
  })

  it('asks for the transaction ID the method requires', async () => {
    fetchMock.mockResolvedValue(json(true, view))
    render(screenFor())
    fireEvent.click(await screen.findByRole('button', { name: 'Send payment details' }))
    expect((await screen.findByRole('alert')).textContent).toContain('Enter the transaction ID from your payment.')
    expect(posts()).toHaveLength(0)
  })

  it('asks for the transaction ID or a screenshot when the ID is optional', async () => {
    fetchMock.mockResolvedValue(json(true, { ...view, method: { ...method, requireReference: false } }))
    render(screenFor())
    fireEvent.click(await screen.findByRole('button', { name: 'Send payment details' }))
    expect((await screen.findByRole('alert')).textContent).toContain('Enter the transaction ID or add a screenshot of the payment.')
    expect(posts()).toHaveLength(0)
  })

  it('holds a reference abroad to one rule, and an Indian store to nothing new', async () => {
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) => (init?.method === 'POST' ? json(true, { success: true }) : json(true, view)))
    store.region = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'vat', fyStartMonth: 1, isIndia: false }
    const { unmount } = render(screenFor())
    fireEvent.change(await screen.findByLabelText('Transaction ID'), { target: { value: 'ref;1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send payment details' }))
    expect((await screen.findByRole('alert')).textContent).toContain('A transaction ID has 4 to 64 characters')
    expect(posts()).toHaveLength(0)
    unmount()

    store.region = undefined
    render(screenFor())
    fireEvent.change(await screen.findByLabelText('Transaction ID'), { target: { value: 'ref;1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send payment details' }))
    await waitFor(() => expect(posts()).toHaveLength(1))
    expect((posts()[0][1].body as FormData).get('reference')).toBe('ref;1')
  })

  it('tells a shopper abroad how to pay by PayPal and that Zelle has no buyer protection; India reads nothing new', async () => {
    const paypal = 'In PayPal, pay for goods and services, never with Friends and Family.'
    const zelle = 'A payment this way is not covered by a buyer protection of the payment service.'
    fetchMock.mockResolvedValue(json(true, view))
    const india = render(screenFor())
    await screen.findByText('pay@shop.example')
    expect(screen.queryByText(paypal)).toBeNull()
    india.unmount()

    store.region = { country: 'US', currency: 'USD', timeZone: 'America/New_York', taxRegime: 'sales_tax', fyStartMonth: 1, isIndia: false }
    const us = render(screenFor())
    expect(await screen.findByText(paypal)).toBeTruthy()
    us.unmount()
    fetchMock.mockResolvedValue(json(true, { ...view, method: { ...method, type: 'zelle', name: 'Zelle', link: '' } }))
    render(screenFor())
    expect(await screen.findByText(zelle)).toBeTruthy()
    expect(screen.queryByText(paypal)).toBeNull()
  })

  it('shows a payment that is being checked instead of the form', async () => {
    fetchMock.mockResolvedValue(json(true, { ...view, canSubmit: false, proof: sent }))
    render(screenFor())
    expect(await screen.findByText('We are checking your payment')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Send payment details' })).toBeNull()
  })

  it('shows why a payment was rejected and takes it again', async () => {
    fetchMock.mockResolvedValue(json(true, { ...view, proof: { ...sent, status: 'rejected', rejectReason: 'No payment with this ID' } }))
    render(screenFor())
    expect(await screen.findByText('Reason: No payment with this ID')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Send payment details' })).toBeTruthy()
  })
})

describe('ManualPayCard', () => {
  beforeEach(() => {
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
    store.region = undefined
  })

  it('names the method and links to the pay screen while the payment is owed', async () => {
    fetchMock.mockResolvedValue(json(true, view))
    render(<ManualPayCard orderId="o1" href="/pay/manual/o1" />)
    expect((await screen.findByRole('link', { name: 'Send payment details' })).getAttribute('href')).toBe('/pay/manual/o1')
    expect(screen.getByText('PayPal (USD)')).toBeTruthy()
  })

  it('lets its button grow with its words on phones, so a label in two lines stays inside', async () => {
    fetchMock.mockResolvedValue(json(true, view))
    render(<ManualPayCard orderId="o1" href="/pay/manual/o1" />)
    const classes = (await screen.findByRole('link', { name: 'Send payment details' })).className.split(/\s+/)
    expect(classes).toEqual(expect.arrayContaining(['max-md:min-h-control', 'max-md:leading-tight', 'max-md:text-center']))
    expect(classes).not.toContain('max-md:h-control')
  })

  it('renders nothing for an order not paid by a manual method', async () => {
    fetchMock.mockResolvedValue(json(false, { error: 'This order is not waiting for a payment by this method.' }))
    const { container } = render(<ManualPayCard orderId="o1" href="/pay/manual/o1" />)
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(container.innerHTML).toBe('')
  })
})
