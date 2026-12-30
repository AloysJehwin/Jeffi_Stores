import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { ToastProvider } from '@/contexts/ToastContext'
import { ProgressHeader, List, ManualControls, manualText, PlatformApps } from '@/components/admin/setup/guide-parts'

vi.mock('@/components/ui/DatePicker', () => ({ default: ({ value }: any) => <span>{value}</span> }))

const counts = { total: 5, done: 2, in_progress: 1, needs_attention: 1, skipped: 1, todo: 0 } as any

describe('guide-parts', () => {
  it('ProgressHeader excludes skipped from the base and shows the buckets', () => {
    render(<ProgressHeader counts={counts} />)
    expect(screen.getByText('2 of 4 done')).toBeInTheDocument()
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '50')
    expect(screen.getByText(/1 need attention/)).toBeInTheDocument()
  })

  it('List renders ordered items and nothing when empty', () => {
    const { container, rerender } = render(<List items={['a', 'b']} ordered />)
    expect(container.querySelector('ol')).not.toBeNull()
    rerender(<List items={[]} />)
    expect(container.firstChild).toBeNull()
  })

  it('manualText describes each state', () => {
    expect(manualText(null)).toBeNull()
    expect(manualText({ state: 'approved', applied_at: null, note: null })).toBe('Marked approved')
    expect(manualText({ state: 'skipped', applied_at: null, note: 'later' })).toBe('Skipped · later')
    expect(manualText({ state: 'applied', applied_at: '2026-01-05', note: null })).toMatch(/^You applied on /)
  })

  it('ManualControls saves approved / skip and hides for read-only', () => {
    const onSave = vi.fn()
    const { container, rerender } = render(<ManualControls state={null} canWrite busy={false} onSave={onSave} />)
    fireEvent.click(screen.getByRole('button', { name: 'Approved' }))
    expect(onSave).toHaveBeenCalledWith({ state: 'approved' })
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }))
    expect(onSave).toHaveBeenCalledWith({ state: 'skipped' })
    expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull()
    rerender(<ManualControls state={null} canWrite={false} busy={false} onSave={onSave} />)
    expect(container.firstChild).toBeNull()
  })

  it('ManualControls "Mark applied" collects a note and saves', () => {
    const onSave = vi.fn()
    render(<ManualControls state="approved" canWrite busy={false} onSave={onSave} />)
    fireEvent.click(screen.getByRole('button', { name: 'Mark applied' }))
    fireEvent.change(screen.getByPlaceholderText(/Reference number/), { target: { value: 'REF1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ state: 'applied', note: 'REF1' }))
    expect(screen.queryByPlaceholderText(/Reference number/)).toBeNull()
  })
})

describe('PlatformApps', () => {
  const item = {
    id: 'meta',
    title: 'Meta app review',
    why: 'Needed for ads',
    status: 'todo',
    keys: { present: [], missing: ['META_KEY'] },
    manual: null,
    consoles: [{ url: 'https://example.com/c', label: 'Console' }],
    steps: ['Open the console'],
    register: [],
    approval: [],
    rejections: [],
  }
  beforeEach(() => vi.unstubAllGlobals())

  it('loads the items, shows missing keys and expands the guide', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ items: [item], counts }), headers: new Headers() })))
    render(<ToastProvider><PlatformApps /></ToastProvider>)
    expect(await screen.findByText('Meta app review')).toBeInTheDocument()
    expect(screen.getByText(/Missing in this admin-service: META_KEY/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /How to get it/ }))
    expect(screen.getByText('Open the console')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Console/ })).toHaveAttribute('href', 'https://example.com/c')
  })

  it('PATCHes a manual state and reloads', async () => {
    const f = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ items: [item], counts }), headers: new Headers() }))
    vi.stubGlobal('fetch', f)
    render(<ToastProvider><PlatformApps /></ToastProvider>)
    fireEvent.click(await screen.findByRole('button', { name: 'Skip' }))
    await waitFor(() => expect((f.mock.calls as any[]).some(c => c[1]?.method === 'PATCH')).toBe(true))
    const patch = (f.mock.calls as any[]).find(c => c[1]?.method === 'PATCH')
    expect(JSON.parse(patch[1].body)).toEqual({ itemId: 'meta', state: 'skipped' })
  })

  it('shows the load error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 500, json: async () => ({ error: 'Boom' }), headers: new Headers() })))
    render(<ToastProvider><PlatformApps /></ToastProvider>)
    expect(await screen.findByText('Boom')).toBeInTheDocument()
  })

  it('loads anew from the error block', async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 500, json: async () => ({}), headers: new Headers() })
      .mockResolvedValue({ ok: true, status: 200, json: async () => ({ items: [item], counts }), headers: new Headers() })
    vi.stubGlobal('fetch', f)
    render(<ToastProvider><PlatformApps /></ToastProvider>)
    expect(await screen.findByText('Could not load')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('Meta app review')).toBeInTheDocument()
    expect(screen.queryByText('Could not load')).toBeNull()
    expect(f.mock.calls.length).toBeGreaterThanOrEqual(2)
  })
})
