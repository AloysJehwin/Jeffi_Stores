import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, renderHook, screen, fireEvent, waitFor } from '@testing-library/react'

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
const apiMock = vi.fn()
vi.mock('@/components/admin/channels/ui', () => ({
  api: (...a: any[]) => apiMock(...a),
  btnGhost: '',
  btnPrimary: '',
  inputCls: '',
  Badge: ({ children }: any) => <span>{children}</span>,
  Banner: ({ children }: any) => <div>{children}</div>,
  Section: ({ title, action, children }: any) => (
    <section>
      <h3>{title}</h3>
      {action}
      {children}
    </section>
  ),
}))
vi.mock('@/components/ui/IconButton', () => ({ default: ({ label, onClick }: any) => <button aria-label={label} onClick={onClick}>{label}</button> }))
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

import RecurringForm, { useFmt } from '@/components/admin/social/RecurringForm'
import { AdminScopesProvider } from '@/contexts/AdminScopesContext'

const networks: any[] = [{ network: 'facebook', status: 'connected' }]

beforeEach(() => {
  apiMock.mockResolvedValue({ ok: true, data: {} })
})

describe('RecurringForm', () => {
  it('creates a same-post rule', async () => {
    const onDone = vi.fn()
    const { container } = render(<AdminScopesProvider role="" scopes={['social:write']}><RecurringForm initial={null} networks={networks} templates={[]} canApprove={false} goAccounts={vi.fn()} onDone={onDone} /></AdminScopesProvider>)
    const create = screen.getByRole('button', { name: 'Create' })
    expect(create).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Launch teaser' } })
    fireEvent.click(screen.getByRole('checkbox', { name: /Facebook/ }))
    fireEvent.change(container.querySelector('textarea')!, { target: { value: 'Big news' } })
    fireEvent.click(create)
    await waitFor(() =>
      expect(apiMock).toHaveBeenCalledWith(
        '/api/admin/social/recurring',
        expect.objectContaining({ method: 'POST', json: expect.objectContaining({ name: 'Launch teaser', platforms: ['fb'], contentMode: 'same' }) })
      )
    )
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(true))
  })

  it('cancel closes without saving', () => {
    const onDone = vi.fn()
    render(<AdminScopesProvider role="" scopes={['social:write']}><RecurringForm initial={null} networks={networks} templates={[]} canApprove={false} goAccounts={vi.fn()} onDone={onDone} /></AdminScopesProvider>)
    fireEvent.click(screen.getAllByRole('button', { name: 'Cancel' })[0])
    expect(onDone).toHaveBeenCalledWith(false)
    expect(apiMock).not.toHaveBeenCalled()
  })

  it('renders nothing without social:write', () => {
    const { container } = render(<RecurringForm initial={null} networks={networks} templates={[]} canApprove={false} goAccounts={vi.fn()} onDone={vi.fn()} />)
    expect(container).toBeEmptyDOMElement()
  })
})

describe('next run times', () => {
  it('are written day before month, like the other dates of the admin, in the time zone of the rule', () => {
    const { result } = renderHook(() => useFmt('UTC'))
    const out = result.current('2026-12-26T10:00:00Z')
    expect(out).toMatch(/26 Dec/)
    expect(out).not.toMatch(/Dec 26/)
  })
})
