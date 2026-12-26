import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import type { ReactElement } from 'react'

const seen = vi.hoisted(() => ({ footer: null as unknown, day: {} as Record<string, unknown>, way: {} as Record<string, unknown>, result: vi.fn(), region: undefined as Record<string, unknown> | undefined }))
vi.mock('@/components/admin/kit', async orig => ({
  ...(await orig<Record<string, unknown>>()),
  Dialog: ({ title, description, footer, children }: Record<string, React.ReactNode>) => {
    seen.footer = footer
    return <section><h2>{title}</h2><p>{description}</p>{children}{footer}</section>
  },
  useActionToast: () => ({ result: seen.result }),
}))
vi.mock('@/components/admin/AdminSelect', () => ({ default: (p: Record<string, unknown>) => { seen.way = p; return null } }))
vi.mock('@/components/ui/DatePicker', () => ({ default: (p: Record<string, unknown>) => { seen.day = p; return null } }))
vi.mock('@/contexts/StoreConfigContext', async orig => {
  const actual = await orig<typeof import('@/contexts/StoreConfigContext')>()
  return { ...actual, useStoreConfig: () => ({ ...actual.useStoreConfig(), region: seen.region }) }
})

import { MarkPaidDialog } from '@admin/app/(admin)/admin/financial/_components/MarkPaidDialog'

const invoice = { order_id: 'o1', order_number: 'ORD-1', invoice_number: 'TS/26-27/022', customer_name: 'Test Buyer', total_amount: 437.54 }
const open = (onPaid = vi.fn()) => ({ onPaid, page: renderToStaticMarkup(<MarkPaidDialog invoice={invoice} onClose={() => {}} onPaid={onPaid} />) })
type Button = ReactElement<{ children: string; onClick: () => unknown }>
/** The dialog's buttons; the second one saves. */
const buttons = () => (seen.footer as ReactElement<{ children: Button[] }>).props.children
const fetchMock = vi.fn()

describe('MarkPaidDialog', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-25T19:00:00Z') }) // the 26th in India, the 25th in Germany
    seen.region = undefined
    seen.result.mockReset()
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('asks how and on which day the invoice was paid, up to today in the store', () => {
    const { page } = open()
    expect(page).toContain('TS/26-27/022 · Test Buyer · ₹437.54')
    expect(page).toContain('Payment Date')
    expect(seen.day).toMatchObject({ value: '2026-12-26', max: '2026-12-26' })
    expect(seen.way).toMatchObject({ label: 'Method', value: 'bank_transfer' })
    expect((seen.way.options as { label: string }[]).map(o => o.label)).toEqual(['Bank Transfer', 'UPI', 'Cash', 'Cheque', 'Card'])

    seen.region = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'simple', fyStartMonth: 1, isIndia: false }
    open()
    expect(seen.day).toMatchObject({ value: '2026-12-25', max: '2026-12-25' })
    expect((seen.way.options as { value: string }[]).map(o => o.value)).toEqual(['bank_transfer', 'cash', 'cheque', 'card'])
  })

  it('sends both with the invoice marked paid, and stays open when that fails', async () => {
    const { onPaid } = open()
    const [, save] = buttons()
    expect(save.props.children).toBe('Mark paid')
    fetchMock.mockRejectedValueOnce(new Error('offline'))
    await save.props.onClick()
    expect(onPaid).not.toHaveBeenCalled()
    expect(seen.result).toHaveBeenLastCalledWith({ ok: false }, expect.anything())

    fetchMock.mockResolvedValueOnce({ ok: true })
    await save.props.onClick()
    expect(fetchMock).toHaveBeenLastCalledWith('/api/admin/orders/o1/payment-status', expect.objectContaining({ method: 'PATCH' }))
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ payment_status: 'paid', payment_mode: 'bank_transfer', paid_on: '2026-12-26' })
    expect(seen.result).toHaveBeenLastCalledWith({ ok: true }, { success: 'Marked as paid.', error: 'Could not mark as paid.' })
    expect(onPaid).toHaveBeenCalledOnce()
  })
})
