import { describe, it, expect, vi, beforeEach } from 'vitest'
import { cleanup, render, screen, fireEvent, waitFor } from '@testing-library/react'

vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn(), showConfirm: vi.fn() }) }))
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => vi.fn() }))
vi.mock('@/components/admin/AIEnrichButton', () => ({ default: ({ children }: any) => <>{children}</> }))
vi.mock('@/components/admin/email-composer/EmailComposer', () => ({
  default: ({ value, onChange }: any) => <textarea aria-label="body" value={value} onChange={e => onChange(e.target.value)} />,
}))
const india = vi.hoisted(() => ({ store: true }))
vi.mock('@/hooks/useStoreIsIndia', () => ({ useStoreIsIndia: () => india.store }))
vi.mock('@/hooks/useStoreFormatters', () => ({
  useStoreFormatters: () => ({ money: (n: number, o?: { fractionDigits?: number }) => `€${n.toFixed(o?.fractionDigits ?? 2)}`, date: String }),
}))

import CrmMailerPanel from '@admin/app/(admin)/admin/crm/CrmMailerPanel'
import CustomerMailerPanel from '@admin/app/(admin)/admin/customers/[id]/_components/CustomerMailerPanel'
import { asAdmin } from '../_support'

const fetchMock = vi.fn(async (url: string, _init?: RequestInit) => ({
  ok: true,
  json: async () =>
    url.startsWith('/api/admin/mailer/products')
      ? { items: [{ name: 'Mug', slug: 'mug', amount: 100, from: true }, { name: 'Cup', slug: 'cup', amount: 24.6 }, { name: 'Nails', slug: 'nails', amount: 236, pack: 'box' }] }
      : { html: '' },
}))
/** What the preview is asked to render once `name` is attached. */
const mailWith = async (name: RegExp) => {
  fireEvent.click(screen.getByRole('button', { name: 'Product' }))
  fireEvent.click(await screen.findByRole('button', { name }))
  fireEvent.click(screen.getByRole('button', { name: 'Preview' }))
  await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => url === '/api/admin/mailer/preview')).toBe(true))
  return JSON.parse(String(fetchMock.mock.calls.findLast(([url]) => url === '/api/admin/mailer/preview')![1]!.body)).template_data.body as string
}

describe('a product attached to a mail', () => {
  beforeEach(() => {
    fetchMock.mockClear()
    vi.stubGlobal('fetch', fetchMock)
    india.store = true
  })
  const crm = () => render(asAdmin(<CrmMailerPanel segmentKey="vip" segmentLabel="VIP" recipientCount={3} onClose={vi.fn()} />))
  const customer = () =>
    render(asAdmin(<CustomerMailerPanel customerId="c1" customerName="Asha" customerEmail="a@x.in" segments={[]} healthScore={null} totalOrders={0} lifetimeValue={0} daysSinceLastOrder={null} lastOrderAt={null} recentOrders={[]} />))

  it('to a segment starts at its lowest price', async () => {
    crm()
    expect(await mailWith(/Mug.*From ₹100/)).toContain('Check out: <strong>Mug</strong> — starting at ₹100\n<a href=')
  })

  it('to one customer starts at its lowest price', async () => {
    customer()
    expect(await mailWith(/Mug.*From ₹100/)).toMatch(/starting at ₹100\n<a href="[^"]*\/products\/mug"/)
  })

  it('is asked for by the pack, as in the shop', async () => {
    crm()
    expect(await mailWith(/^Nails.*₹236 \/ box$/)).toContain('starting at ₹236 / box\n')
    cleanup()
    fetchMock.mockClear()
    customer()
    expect(await mailWith(/^Nails.*₹236 \/ box$/)).toContain('starting at ₹236 / box\n')
  })

  it('has its one price without options, in the money of a store abroad', async () => {
    india.store = false
    crm()
    expect(await mailWith(/^Cup.*€25$/)).toContain('starting at €25\n')
  })
})
