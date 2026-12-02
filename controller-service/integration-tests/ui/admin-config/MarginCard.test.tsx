import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { ToastProvider } from '@/contexts/ToastContext'

let canWrite = true
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => canWrite }))

import MarginCard from '@controller/app/(controller)/controller/pricing/MarginCard'

function mockFetch(get: { ok: boolean; body: any }, put?: { ok: boolean; body: any }) {
  const f = vi.fn<(...a: any[]) => any>(async (_u: string, init?: any) => {
    if (init?.method === 'PUT') return { ok: put?.ok ?? true, json: async () => put?.body }
    return { ok: get.ok, json: async () => get.body }
  })
  vi.stubGlobal('fetch', f)
  return f
}
const renderIt = (kind: 'ai' | 'shipping', onChange?: (n: number) => void) =>
  render(
    <ToastProvider>
      <MarginCard kind={kind} onChange={onChange} />
    </ToastProvider>,
  )

describe('Admin MarginCard', () => {
  beforeEach(() => {
    canWrite = true
  })

  it('shows the AI margin, its copy and the factor, and reports the loaded value', async () => {
    mockFetch({ ok: true, body: { ai: 200, shipping: 40 } })
    const onChange = vi.fn()
    renderIt('ai', onChange)
    expect(await screen.findByText('3× cost')).toBeInTheDocument()
    expect(screen.getByText('AI margin')).toBeInTheDocument()
    expect(screen.getByText(/real cost \(exact model, cache use, live USD rate\) plus this margin/)).toBeInTheDocument()
    expect((screen.getByRole('spinbutton') as HTMLInputElement).value).toBe('200')
    expect(onChange).toHaveBeenCalledWith(200)
    expect(screen.getByRole('button', { name: 'Save margin' })).toBeDisabled()
  })

  it('shows the shipping margin with Delhivery copy', async () => {
    mockFetch({ ok: true, body: { ai: 200, shipping: 40 } })
    renderIt('shipping')
    expect(await screen.findByText('1.4× cost')).toBeInTheDocument()
    expect(screen.getByText('Shipping margin')).toBeInTheDocument()
    expect(screen.getByText(/Delhivery's charge for each shipment plus this margin, for every store/)).toBeInTheDocument()
  })

  it('updates the factor as you type and PUTs the margin on save', async () => {
    const f = mockFetch({ ok: true, body: { ai: 200, shipping: 40 } }, { ok: true, body: { ai: 200, shipping: 60 } })
    const onChange = vi.fn()
    renderIt('shipping', onChange)
    await screen.findByText('1.4× cost')
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '60' } })
    expect(screen.getByText('1.6× cost')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Save margin' }))
    expect(await screen.findByText('Shipping margin saved')).toBeInTheDocument()
    const put = f.mock.calls.find(c => c[1]?.method === 'PUT')!
    expect(put[0]).toBe('/api/admin/ecom/margins')
    expect(JSON.parse(put[1].body)).toEqual({ kind: 'shipping', marginPct: 60 })
    expect(onChange).toHaveBeenLastCalledWith(60)
    expect(screen.getByRole('button', { name: 'Save margin' })).toBeDisabled()
  })

  it('rejects an out-of-range value and shows a save failure', async () => {
    mockFetch({ ok: true, body: { ai: 200, shipping: 40 } }, { ok: false, body: { error: 'Nope' } })
    renderIt('ai')
    await screen.findByText('3× cost')
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '2000' } })
    expect(screen.getByText('Enter a percentage from 0 to 1000.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save margin' })).toBeDisabled()
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '150' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save margin' }))
    expect(await screen.findByText('Nope')).toBeInTheDocument()
  })

  it('reports a load failure and keeps the input disabled', async () => {
    mockFetch({ ok: false, body: { error: 'Not allowed to read margins' } })
    renderIt('ai')
    expect(await screen.findByText('Not allowed to read margins')).toBeInTheDocument()
    expect(screen.getByRole('spinbutton')).toBeDisabled()
  })

  it('is read-only without write access', async () => {
    canWrite = false
    mockFetch({ ok: true, body: { ai: 200, shipping: 40 } })
    renderIt('shipping')
    await screen.findByText('1.4× cost')
    expect(screen.getByRole('spinbutton')).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Save margin' })).toBeNull()
  })
})
