import { describe, it, expect, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { mockReducedMotion } from '../../../../infra/shared/store-core/integration-tests/ui/admin-dashboard/fixtures'
import { asAdmin } from '../_support'

const { api, useOverviewData } = vi.hoisted(() => {
  const api = { data: null as unknown }
  return { api, useOverviewData: () => ({ data: api.data, error: null, loading: !api.data, reload: () => {} }) }
})
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => '/admin/financial',
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock('@/components/admin/overview/kit', async orig => ({ ...(await orig<any>()), usePeriod: () => [{ from: '2026-12-01', to: '2026-12-26' }, vi.fn()], useOverviewData }))
vi.mock('@/components/admin/kit/period', async orig => ({ ...(await orig<any>()), useOverviewData }))

import { AiCostsTab } from '@admin/app/(admin)/admin/financial/_components/AiCostsTab'
import { CodRemittanceTab } from '@admin/app/(admin)/admin/financial/_components/CodRemittanceTab'
import { MessagingTab } from '@admin/app/(admin)/admin/financial/_components/MessagingTab'
import { PayablesTab } from '@admin/app/(admin)/admin/financial/_components/PayablesTab'

const range = { from: '2026-12-01', to: '2026-12-26' }
const frame = { range, previous_range: range, bucket: 'day', series: [] }
const totals = (...keys: string[]) => Object.fromEntries(keys.map(k => [k, 0]))
const show = (tab: React.ReactElement, data: Record<string, unknown>) => {
  mockReducedMotion(true)
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, json: async () => ({}) })))
  api.data = { ...frame, ...data }
  return render(asAdmin(tab))
}
/** The first cell of each row of the table under a heading. */
const firstCells = (heading: string) => {
  let box: HTMLElement | null = screen.getByRole('heading', { name: heading })
  while (box && !box.querySelector('table')) box = box.parentElement
  return within(box!.querySelector('table')!).getAllByRole('row').slice(1).map(r => r.querySelector('td')!.textContent)
}

describe('Finance names what it lists', () => {
  it('Messaging: the mails and messages sent', () => {
    const c = totals('total', 'sms', 'whatsapp', 'email', 'sends', 'failed')
    const by_template = ['admin_otp', 'otp', 'return_status', 'order_adjustment_requested', 'payment_retry', ''].map((slug, i) => ({ slug, channel: 'email', sends: 9 - i, spent: 9 - i }))
    show(<MessagingTab />, { current: c, previous: c, by_channel: [], by_direction: [], by_template, by_campaign: [], top_recipients: [] })
    expect(firstCells('By template')).toEqual(['Admin sign-in code', 'Sign-in code', 'Return status', 'Order adjustment requested', 'Payment retry', 'Other'])
  })

  it('AI costs: who answered, and that nobody did', () => {
    const c = totals('calls', 'price_inr', 'failed', 'unpaid')
    const by_provider = ['azure', 'anthropic', 'platform', 'auto'].map(key => ({ key, calls: 1, price_inr: 1, failed: 0 }))
    show(<AiCostsTab />, { current: c, previous: c, by_capability: [], by_provider, by_feature: [], providers: by_provider.map(p => p.key), top_refs: [] })
    expect(firstCells('By provider')).toEqual(['Azure', 'Anthropic (Claude)', 'Fixed price', 'Unknown'])
  })

  it("Payables: how far a bill is paid, in the orders' words", () => {
    const c = totals('outstanding', 'due_this_week', 'overdue', 'paid', 'bills_open')
    const bill = (id: string, status: string) => ({ id, expense_number: id, supplier_id: null, supplier_name: 'Acme', total_amount: 100, paid_amount: 40, due_date: null, days_overdue: null, status })
    show(<PayablesTab />, { current: c, previous: c, pay_methods: [], by_dim: [], by_dim2: [], top: [bill('EXP-1', 'unpaid'), bill('EXP-2', 'partial')] })
    expect(screen.getByText('Unpaid')).toBeInTheDocument()
    expect(screen.getByText('Partially paid')).toBeInTheDocument()
  })

  it('COD Remittance: a chart by day is not called weekly', () => {
    const c = totals('collected_count', 'collected_amount', 'pending_count', 'pending_amount', 'remitted_count', 'remitted_amount')
    show(<CodRemittanceTab />, { current: c, previous: c, by_dim: [], top: [], series: [{ label: '2026-12-01', collected: 5, remitted: 0 }] })
    expect(screen.getByText('Cash on delivery')).toBeInTheDocument()
    expect(screen.getByText('by day')).toBeInTheDocument()
    expect(screen.queryByText(/weekly/i)).toBeNull()
  })
})
