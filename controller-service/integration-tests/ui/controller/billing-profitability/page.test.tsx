import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'

const m = vi.hoisted(() => ({ controllerPageArea: vi.fn<(...a: any[]) => any>() }))
vi.mock('@/lib/controller-auth/page', () => m)
vi.mock('next/navigation', () => ({ usePathname: () => '/billing/profitability', useSearchParams: () => new URLSearchParams() }))
vi.mock('@controller/app/(controller)/controller/billing/_components/profitability/ProfitabilityBody', () => ({
  ProfitabilityBody: ({ period, tenant }: any) => <div data-testid="body">{JSON.stringify({ period, tenant })}</div>,
  ProfitabilityStorePicker: ({ tenant }: any) => <div data-testid="picker">{`picker|${tenant}`}</div>,
}))

import BillingProfitabilityPage from '@controller/app/(controller)/controller/billing/profitability/page'
import Loading from '@controller/app/(controller)/controller/billing/profitability/loading'
import { DESCRIPTION } from '@controller/app/(controller)/controller/billing/_components/profitability/groups'
import { STORE_A } from './fixtures'

const sp = (o: Record<string, string | string[] | undefined>) => ({ searchParams: Promise.resolve(o) })
const body = () => JSON.parse(screen.getByTestId('body').textContent!)

beforeEach(() => {
  m.controllerPageArea.mockResolvedValue({ email: 'owner@x.test' })
})

describe('BillingProfitabilityPage', () => {
  it('checks the billing area', async () => {
    render(await BillingProfitabilityPage(sp({})))
    expect(m.controllerPageArea).toHaveBeenCalledWith('billing')
  })

  it('does not render when the area check rejects', async () => {
    m.controllerPageArea.mockRejectedValue(new Error('NEXT_REDIRECT'))
    await expect(BillingProfitabilityPage(sp({}))).rejects.toThrow('NEXT_REDIRECT')
  })

  it('shows the Billing header and the three tabs with Profitability selected', async () => {
    render(await BillingProfitabilityPage(sp({})))
    expect(screen.getByRole('heading', { name: 'Billing' })).toBeInTheDocument()
    expect(screen.getByText(DESCRIPTION)).toBeInTheDocument()
    const tabs = screen.getAllByRole('tab')
    expect(tabs.map(t => t.textContent)).toEqual(['Overview', 'All stores', 'Profitability'])
    expect(tabs.map(t => t.getAttribute('href'))).toEqual(['/billing', '/billing?tab=list', '/billing/profitability'])
    expect(screen.getByRole('tab', { name: 'Profitability' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'false')
  })

  it('hands the parsed period to the body', async () => {
    render(await BillingProfitabilityPage(sp({ from: '2026-11-01', to: '2026-11-07' })))
    expect(body().period).toEqual({ from: '2026-11-01', to: '2026-11-07' })
  })

  it('passes no tenant for all stores', async () => {
    render(await BillingProfitabilityPage(sp({})))
    expect(body().tenant).toBe('')
  })

  it('passes a valid uuid tenant lowercased', async () => {
    render(await BillingProfitabilityPage(sp({ tenant: STORE_A.toUpperCase() })))
    expect(body().tenant).toBe(STORE_A)
    expect(screen.getByTestId('picker')).toHaveTextContent(`picker|${STORE_A}`)
  })

  it('puts the store picker on the tab line, after the tabs', async () => {
    render(await BillingProfitabilityPage(sp({})))
    const picker = screen.getByTestId('picker')
    expect(picker).toHaveTextContent('picker|')
    expect(screen.getByRole('tablist').parentElement!.parentElement).toContainElement(picker)
  })

  it('uses the first value of a repeated tenant param', async () => {
    render(await BillingProfitabilityPage(sp({ tenant: [STORE_A, 'x'] })))
    expect(body().tenant).toBe(STORE_A)
  })

  it.each(['nope', "' OR 1=1 --", `${STORE_A}0`, ''])('turns the invalid tenant %j into all stores', async t => {
    render(await BillingProfitabilityPage(sp({ tenant: t })))
    expect(body().tenant).toBe('')
  })
})

describe('Profitability loading', () => {
  it('is a busy status region with the Billing header', () => {
    render(<Loading />)
    expect(screen.getByRole('status', { name: 'Loading Profitability' })).toHaveAttribute('aria-busy', 'true')
    expect(screen.getByRole('heading', { name: 'Billing' })).toBeInTheDocument()
    expect(screen.getByText(DESCRIPTION)).toBeInTheDocument()
  })

  it('shows the three tabs with Profitability active', () => {
    render(<Loading />)
    for (const t of ['Overview', 'All stores', 'Profitability']) expect(screen.getByText(t)).toBeInTheDocument()
    expect(screen.getByText('Profitability').className).toContain('border-accent-500')
    expect(screen.getByText('Overview').className).not.toContain('border-accent-500')
  })

  it('shimmers the store picker and the period on the tab line', () => {
    render(<Loading />)
    expect(screen.getByText('Profitability').parentElement!.nextElementSibling!.querySelectorAll('.h-control')).toHaveLength(2)
  })

  it('shows the body skeleton including the per-store card', () => {
    render(<Loading />)
    expect(screen.getByText('Profit by store')).toBeInTheDocument()
    expect(screen.getByText('Income vs spend')).toBeInTheDocument()
  })
})
