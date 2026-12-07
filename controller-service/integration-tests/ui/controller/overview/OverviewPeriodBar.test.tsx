import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'

const nav = vi.hoisted(() => ({ router: { replace: vi.fn(), refresh: vi.fn() }, query: 'foo=bar&from=2026-11-01&to=2026-11-07' }))
vi.mock('next/navigation', () => ({
  useRouter: () => nav.router,
  usePathname: () => '/controller',
  useSearchParams: () => new URLSearchParams(nav.query),
}))
vi.mock('@/components/ui/DatePicker', () => ({
  default: (p: any) => <input aria-label={p['aria-label']} value={p.value} readOnly />,
  formatDisplay: (s: string) => s,
}))

import OverviewPeriodBar from '@controller/app/(controller)/controller/_components/overview/OverviewPeriodBar'

beforeEach(() => {
  nav.query = 'foo=bar&from=2026-11-01&to=2026-11-07'
})

describe('OverviewPeriodBar', () => {
  it('shows the period from the URL and its comparison span', () => {
    render(<OverviewPeriodBar />)
    fireEvent.click(screen.getByRole('button', { name: 'Choose period' }))
    expect(screen.getByLabelText('From')).toHaveValue('2026-11-01')
    expect(screen.getByLabelText('To')).toHaveValue('2026-11-07')
    expect(screen.getByText('vs 2026-10-25 to 2026-10-31')).toBeInTheDocument()
  })

  it('picking a preset replaces the URL with from and to, keeping other params', () => {
    render(<OverviewPeriodBar />)
    fireEvent.click(screen.getByRole('button', { name: 'Today' }))
    expect(nav.router.replace).toHaveBeenCalledTimes(1)
    const [url, opts] = nav.router.replace.mock.calls[0]
    expect(url).toMatch(/^\/controller\?/)
    const q = new URL(url, 'http://x').searchParams
    expect(q.get('foo')).toBe('bar')
    expect(q.get('from')).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(q.get('to')).toBe(q.get('from'))
    expect(opts).toEqual({ scroll: false })
  })

  it('a longer preset spans more than a day', () => {
    render(<OverviewPeriodBar />)
    fireEvent.click(screen.getByRole('button', { name: '7 days' }))
    const q = new URL(nav.router.replace.mock.calls[0][0], 'http://x').searchParams
    expect(q.get('from')! < q.get('to')!).toBe(true)
  })

  it('Refresh re-runs the sections without changing the URL', () => {
    render(<OverviewPeriodBar />)
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    expect(nav.router.refresh).toHaveBeenCalledTimes(1)
    expect(nav.router.replace).not.toHaveBeenCalled()
  })

  it('falls back to the 30 day period without a query', () => {
    nav.query = ''
    render(<OverviewPeriodBar />)
    fireEvent.click(screen.getByRole('button', { name: 'Choose period' }))
    expect((screen.getByLabelText('From') as HTMLInputElement).value < (screen.getByLabelText('To') as HTMLInputElement).value).toBe(true)
  })
})
