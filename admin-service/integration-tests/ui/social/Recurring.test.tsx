import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const confirm = vi.fn()
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => confirm }))
const toastResult = vi.fn()
vi.mock('@/components/admin/kit', () => ({
  useActionToast: () => ({ result: toastResult }),
  NumberInput: (p: any) => <input {...p} />,
  SegmentedControl: ({ options, value, onChange, ariaLabel }: any) => (
    <div role="group" aria-label={ariaLabel}>
      {options.map((o: any) => (
        <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  ),
}))
vi.mock('@/components/admin/kit/skeleton', () => ({ LoadingLines: () => <div>loading</div> }))
const apiMock = vi.fn()
vi.mock('@/components/admin/channels/ui', () => ({
  api: (...a: any[]) => apiMock(...a),
  btnGhost: '',
  btnPrimary: '',
  inputCls: '',
  Badge: ({ children }: any) => <span>{children}</span>,
  Banner: ({ children }: any) => <div>{children}</div>,
  Empty: ({ msg }: any) => <div>{msg}</div>,
  Section: ({ title, action, children }: any) => (
    <section>
      <h3>{title}</h3>
      {action}
      {children}
    </section>
  ),
}))
vi.mock('@/components/ui/IconButton', () => ({
  default: ({ label, onClick, disabled }: any) => (
    <button aria-label={label} disabled={disabled} onClick={onClick}>
      {label}
    </button>
  ),
}))
vi.mock('@/components/ui/DatePicker', () => ({ default: () => <div /> }))
vi.mock('@/components/admin/AdminSelect', () => ({
  default: ({ ariaLabel, value, options, onChange }: any) => (
    <select aria-label={ariaLabel} value={value} onChange={e => onChange?.(e.target.value)}>
      {options.map((o: any) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  ),
}))
vi.mock('@/components/admin/AdminTypeahead', () => ({ default: () => <div /> }))
vi.mock('@/components/admin/AIEnrichButton', () => ({ default: ({ children }: any) => <div>{children}</div> }))
vi.mock('@/components/admin/ImageUrlInput', () => ({ default: () => <div /> }))

import Recurring from '@/components/admin/social/Recurring'
import { AdminScopesProvider } from '@/contexts/AdminScopesContext'

const networks: any[] = [{ network: 'facebook', status: 'connected' }]
const rule = (o: any = {}) => ({
  id: 'r1', name: 'Weekly tip', cadence: 'daily', weekdays: null, monthDay: null, timeOfDay: '10:00', timeZone: 'Asia/Kolkata',
  startDate: '2026-12-01', endDate: null, maxRuns: null, platforms: ['fb'], contentMode: 'same', content: { post: { caption: 'Hi' } },
  requireApproval: false, rotationIndex: 0, status: 'active', nextRunAt: '2026-12-16T04:30:00Z', runsCount: 2, lastRunAt: null,
  lastError: null, createdAt: '2026-12-01T00:00:00Z', upcoming: ['2026-12-16T04:30:00Z'], ...o,
})

let rules: any[] = []
const renderIt = () =>
  render(
    <AdminScopesProvider role="" scopes={['social:write']}>
      <Recurring networks={networks} canApprove={false} goAccounts={vi.fn()} />
    </AdminScopesProvider>
  )

beforeEach(() => {
  rules = [rule()]
  confirm.mockResolvedValue(true)
  apiMock.mockImplementation(async (url: string, opts?: any) => {
    if (url === '/api/admin/social/recurring' && !opts?.method) return { ok: true, data: { rules } }
    if (url === '/api/admin/social/templates') return { ok: true, data: { templates: [] } }
    if (url.endsWith('/runs')) return { ok: true, data: { runs: [] } }
    return { ok: true, data: {} }
  })
})

describe('Recurring', () => {
  it('lists the rules with their status', async () => {
    renderIt()
    expect(await screen.findByText('Weekly tip')).toBeInTheDocument()
    expect(screen.getByText('Active')).toBeInTheDocument()
    expect(apiMock).toHaveBeenCalledWith('/api/admin/social/recurring')
  })

  it("writes a rule's runs as the rest of the admin writes a time, on the rule's own clock, with the weekday", async () => {
    rules = [
      rule({ nextRunAt: '2026-12-26T04:30:00Z', upcoming: ['2026-12-26T04:30:00Z', '2027-01-01T04:30:00Z'] }),
      rule({ id: 'r2', name: 'Berlin tip', timeZone: 'Europe/Berlin', nextRunAt: '2026-12-26T09:00:00Z' }),
    ]
    renderIt()
    expect(await screen.findAllByText(/^Next: Sat, 26 Dec 2026, 10:00 am · /)).toHaveLength(2)
    expect(screen.getByText(/: Fri, 1 Jan 2027, 10:00 am$/)).toBeInTheDocument()
  })

  it('says so when there are none', async () => {
    rules = []
    renderIt()
    expect(await screen.findByText('No recurring posts yet.')).toBeInTheDocument()
  })

  it('pauses an active rule', async () => {
    renderIt()
    fireEvent.click(await screen.findByRole('button', { name: 'Pause' }))
    await waitFor(() =>
      expect(apiMock).toHaveBeenCalledWith('/api/admin/social/recurring/r1', { method: 'PATCH', json: { status: 'paused' } })
    )
  })

  it('deletes only after confirming', async () => {
    renderIt()
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(apiMock).toHaveBeenCalledWith('/api/admin/social/recurring/r1', { method: 'DELETE' }))
    expect(confirm).toHaveBeenCalled()
  })

  it('keeps the rule when the confirmation is declined', async () => {
    confirm.mockResolvedValue(false)
    renderIt()
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(confirm).toHaveBeenCalled())
    expect(apiMock).not.toHaveBeenCalledWith('/api/admin/social/recurring/r1', { method: 'DELETE' })
  })

  it('shows the run history for a rule', async () => {
    renderIt()
    fireEvent.click(await screen.findByRole('button', { name: 'Run history' }))
    expect(await screen.findByText('No runs yet.')).toBeInTheDocument()
    expect(apiMock).toHaveBeenCalledWith('/api/admin/social/recurring/r1/runs')
  })

  it('creates a same-post rule from the inline editor', async () => {
    const { container } = renderIt()
    fireEvent.click(await screen.findByRole('button', { name: 'New recurring post' }))
    const create = screen.getByRole('button', { name: 'Create' })
    expect(create).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Launch teaser' } })
    fireEvent.click(screen.getByRole('checkbox', { name: /Facebook/ }))
    fireEvent.change(container.querySelector('textarea')!, { target: { value: 'Big news' } })
    expect(create).toBeEnabled()
    fireEvent.click(create)
    await waitFor(() =>
      expect(apiMock).toHaveBeenCalledWith(
        '/api/admin/social/recurring',
        expect.objectContaining({
          method: 'POST',
          json: expect.objectContaining({
            name: 'Launch teaser',
            platforms: ['fb'],
            contentMode: 'same',
            content: expect.objectContaining({ post: expect.objectContaining({ caption: 'Big news' }) }),
          }),
        })
      )
    )
    await waitFor(() => expect(toastResult).toHaveBeenCalledWith({ ok: true, text: 'Recurring post saved' }))
  })
})
