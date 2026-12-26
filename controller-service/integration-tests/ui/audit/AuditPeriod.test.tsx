import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { istToday, presetRange } from '@/lib/overview/period'

const push = vi.fn<(...a: any[]) => any>()
let search = new URLSearchParams('')
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }), usePathname: () => '/audit', useSearchParams: () => search }))
vi.mock('@/components/ui/DatePicker', async orig => ({
  ...(await orig<any>()),
  default: ({ value, onChange, 'aria-label': label }: { value: string; onChange: (v: string) => void; 'aria-label': string }) => (
    <input aria-label={label} value={value} onChange={e => onChange(e.target.value)} />
  ),
}))

import AuditPeriod from '@controller/app/(controller)/controller/audit/_components/AuditPeriod'

const openDates = () => fireEvent.click(screen.getByRole('button', { name: 'Choose period' }))

beforeEach(() => {
  search = new URLSearchParams('')
  push.mockReset()
})

describe('AuditPeriod', () => {
  it('shows the last 7 days when no dates are picked', () => {
    render(<AuditPeriod />)
    expect(screen.getByRole('button', { name: '7 days' })).toHaveAttribute('aria-pressed', 'true')
    openDates()
    const r = presetRange('7d', istToday())
    expect(screen.getByLabelText('From')).toHaveValue(r.from)
    expect(screen.getByLabelText('To')).toHaveValue(r.to)
  })

  it('writes a preset into ?from&to, keeping the filters and dropping ?page', () => {
    search = new URLSearchParams('source=wallet&page=3')
    render(<AuditPeriod />)
    fireEvent.click(screen.getByRole('button', { name: '30 days' }))
    const url = new URL(push.mock.calls[0][0], 'http://x')
    const r = presetRange('30d', istToday())
    expect(url.pathname).toBe('/audit')
    expect(url.searchParams.get('source')).toBe('wallet')
    expect(url.searchParams.get('from')).toBe(r.from)
    expect(url.searchParams.get('to')).toBe(r.to)
    expect(url.searchParams.has('page')).toBe(false)
  })

  it('takes custom dates from the pickers', () => {
    search = new URLSearchParams('from=2026-11-01&to=2026-11-10')
    render(<AuditPeriod />)
    openDates()
    expect(screen.queryByRole('button', { pressed: true })).toBeNull()
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-11-03' } })
    expect(push.mock.calls[0][0]).toContain('from=2026-11-03&to=2026-11-10')
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-11-08' } })
    expect(push.mock.calls[1][0]).toContain('from=2026-11-01&to=2026-11-08')
  })
})
