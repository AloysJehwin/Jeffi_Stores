import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const toastResult = vi.fn()
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => vi.fn().mockResolvedValue(true) }))
vi.mock('@/components/admin/kit', () => ({ useActionToast: () => ({ result: toastResult }) }))
let canWrite = true
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => canWrite }))
const apiMock = vi.fn()
vi.mock('@/components/admin/channels/ui', () => ({
  api: (...a: any[]) => apiMock(...a),
  btnGhost: '',
  btnPrimary: '',
  inputCls: '',
  count: (n: number) => String(n),
  Badge: ({ children }: any) => <span>{children}</span>,
  Empty: ({ msg }: any) => <div>{msg}</div>,
  Kpi: ({ label, value }: any) => <div>{label}:{value}</div>,
  KpiGrid: ({ children }: any) => <div>{children}</div>,
  Section: ({ title, children }: any) => <section><h3>{title}</h3>{children}</section>,
  Table: ({ rows, cols }: any) => (
    <table>
      <tbody>
        {rows.map((r: any) => (
          <tr key={r.retailerId}>{cols.map((c: any) => <td key={c.key}>{c.render(r)}</td>)}</tr>
        ))}
      </tbody>
    </table>
  ),
}))

import Catalog from '@/components/admin/social/Catalog'

const ready = {
  state: 'ready',
  catalogs: [{ id: 'c1', name: 'Main' }],
  selected: { id: 'c1', name: 'Main' },
  summary: { id: 'c1', name: 'Main', productCount: 7 },
  items: [{ retailerId: 'SKU1', name: 'Alpha', price: '10 INR', availability: 'in stock', imageUrl: null }],
}

beforeEach(() => {
  vi.clearAllMocks()
  canWrite = true
})

describe('Catalog tab', () => {
  it('asks to reconnect when catalog access is missing', async () => {
    apiMock.mockResolvedValue({ ok: true, data: { state: 'reconnect', catalogs: [], items: [] } })
    render(<Catalog />)
    expect(await screen.findByText(/Reconnect Facebook in Accounts/)).toBeTruthy()
  })

  it('shows the summary and items, pushes products and removes an item', async () => {
    apiMock.mockImplementation(async (url: string, init?: any) => {
      if (init?.method === 'POST') return { ok: true, data: { ok: true } }
      return { ok: true, data: ready }
    })
    render(<Catalog />)
    expect(await screen.findByText('Products in catalog:7')).toBeTruthy()
    expect(screen.getByText('SKU1')).toBeTruthy()
    fireEvent.click(screen.getByText('Push all active products'))
    await waitFor(() => expect(apiMock).toHaveBeenCalledWith('/api/admin/social/catalog', expect.objectContaining({ method: 'POST', json: { action: 'sync' } })))
    // Off while the push is on its way.
    await waitFor(() => expect(screen.getByLabelText('Remove SKU1')).toBeEnabled())
    fireEvent.click(screen.getByLabelText('Remove SKU1'))
    await waitFor(() => expect(apiMock).toHaveBeenCalledWith('/api/admin/social/catalog', expect.objectContaining({ json: { action: 'delete', retailerId: 'SKU1' } })))
  })

  it('hides write actions for read-only admins', async () => {
    canWrite = false
    apiMock.mockResolvedValue({ ok: true, data: ready })
    render(<Catalog />)
    await screen.findByText('SKU1')
    expect(screen.queryByText('Push all active products')).toBeNull()
    expect(screen.queryByLabelText('Remove SKU1')).toBeNull()
  })
})
