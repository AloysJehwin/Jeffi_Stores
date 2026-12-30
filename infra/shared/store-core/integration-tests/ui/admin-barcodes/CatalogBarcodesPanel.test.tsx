import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const showToast = vi.fn()
vi.mock('@/contexts/ToastContext', () => ({ useToastOptional: () => ({ showToast }), useToast: () => ({ showToast }) }))
let canWrite = true
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => canWrite }))
vi.mock('@/components/admin/AdminSelect', () => ({
  default: ({ value, options, onChange, label }: any) => (
    <select aria-label={label} value={value} onChange={e => onChange(e.target.value)}>
      {options.map((o: any) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  ),
}))
vi.mock('@/components/admin/barcodes/SheetImport', () => ({ default: () => <div>sheet stub</div> }))

import CatalogBarcodesPanel from '@/components/admin/barcodes/CatalogBarcodesPanel'

const payload = (run: any = null) => ({
  brands: [{ brandId: 'b1', brand: 'Taparia', units: 120, withGtin: 30, withAsin: 10, bySource: { amazon: 10, brand_sheet: 20, scan: 0, manual: 0, unknown: 0 } }],
  run,
  prefixes: [{ brandId: 'b1', brand: 'Taparia', prefix: '0840203', count: 5, samples: [] }],
})
const ok = (data: unknown) => ({ ok: true, json: async () => data })

describe('CatalogBarcodesPanel', () => {
  let fetchMock: ReturnType<typeof vi.fn<(...a: any[]) => any>>
  let current: any
  beforeEach(() => {
    canWrite = true
    showToast.mockReset()
    current = payload()
    fetchMock = vi.fn<(...a: any[]) => any>().mockImplementation(async (_u: string, init?: any) => (init?.method ? ok({ ok: true }) : ok(current)))
    vi.stubGlobal('fetch', fetchMock)
  })

  it('shows coverage per brand and starts a dry run for the chosen brand', async () => {
    render(<CatalogBarcodesPanel />)
    expect((await screen.findAllByText('Taparia')).length).toBeGreaterThan(0)
    expect(screen.getByText('(25%)')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Brand'), { target: { value: 'b1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Dry run' }))
    await waitFor(() => expect(fetchMock.mock.calls.some(c => c[1]?.method === 'POST' && JSON.parse(c[1].body).mode === 'dry_run' && JSON.parse(c[1].body).brandId === 'b1')).toBe(true))
  })

  it('shows progress and the dry-run report, and pauses an active run', async () => {
    current = payload({ id: 'r1', mode: 'dry_run', status: 'running', processed: 10, total: 120, error: null, counts: { b1: { brand: 'Taparia', units: 10, safe: 4, review: 3, notFound: 2, errors: 1, prefixes: {} } }, samples: [] })
    render(<CatalogBarcodesPanel />)
    expect(await screen.findByText('10 of 120 units')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Dry run' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }))
    await waitFor(() => expect(fetchMock.mock.calls.some(c => c[1]?.method === 'PATCH' && JSON.parse(c[1].body).action === 'pause')).toBe(true))
  })

  it('records a prefix decision', async () => {
    render(<CatalogBarcodesPanel />)
    fireEvent.click(await screen.findByRole('button', { name: /Prefixes/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Trust' }))
    await waitFor(() => expect(fetchMock.mock.calls.some(c => c[1]?.method === 'PUT' && JSON.parse(c[1].body).status === 'trusted')).toBe(true))
  })

  it('is read-only without products:write', async () => {
    canWrite = false
    render(<CatalogBarcodesPanel />)
    await screen.findAllByText('Taparia')
    expect(screen.queryByRole('button', { name: 'Dry run' })).not.toBeInTheDocument()
    expect(screen.queryByText('sheet stub')).not.toBeInTheDocument()
  })
})
