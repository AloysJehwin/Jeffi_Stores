import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const showToast = vi.fn()
vi.mock('@/contexts/ToastContext', () => ({ useToastOptional: () => ({ showToast }), useToast: () => ({ showToast }) }))
let canWrite = true
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => canWrite }))
const confirm = vi.fn()
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => confirm }))
vi.mock('@/components/admin/AdminSelect', () => ({
  default: ({ value, options, onChange, label, ariaLabel }: any) => (
    <select aria-label={label ?? ariaLabel} value={value} onChange={e => onChange(e.target.value)}>
      {options.map((o: any) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  ),
}))
vi.mock('@/components/admin/channels/ConversionsPreview', () => ({
  default: () => <div>preview stub</div>,
  ProductSearch: ({ onPick, placeholder }: any) => (
    <button type="button" onClick={() => onPick({ id: 'p9', name: 'Ring Spanner', sku: 'RS-1' })}>
      {placeholder}
    </button>
  ),
}))

import ConversionsPanel from '@/components/admin/channels/ConversionsPanel'

const defaults = { mode: 'family', overflow: 'merge', axisMap: {}, kind: null, defaults: {}, title: '{brand} {name} {values}', images: 'unit_first', gtin: 'exempt_brands', placeholderParcel: 'warn', channelCategory: null, fields: {} }
const categoryRule = { id: 'r1', channel: 'amazon', scope: 'category', categoryId: 'c1', productId: null, mode: 'standalone', channelCategory: null, settings: { overflow: 'split' }, updatedBy: null, updatedAt: null, target: 'Hand Tools' }
const payload = { channel: 'amazon', defaults, limits: { maxAxes: 2, titleMax: 200, images: { min: 1, max: 9 }, wholeRupees: false }, rules: [categoryRule] }
const categories = [
  { id: 'c1', name: 'Hand Tools', parent_category_id: null },
  { id: 'c2', name: 'Spanners', parent_category_id: 'c1' },
]
const ok = (data: unknown) => ({ ok: true, json: async () => data })
const bodyOf = (call: any[]) => JSON.parse(call[1].body)

describe('ConversionsPanel', () => {
  let fetchMock: ReturnType<typeof vi.fn<(...a: any[]) => any>>
  const writes = (method: string) => fetchMock.mock.calls.filter(c => c[1]?.method === method)
  beforeEach(() => {
    canWrite = true
    showToast.mockReset()
    confirm.mockReset().mockResolvedValue(true)
    fetchMock = vi.fn<(...a: any[]) => any>().mockImplementation(async (url: string, init?: any) => {
      if (init?.method) return ok({ ok: true })
      return ok(url.startsWith('/api/categories') ? { categories } : payload)
    })
    vi.stubGlobal('fetch', fetchMock)
  })

  it('shows the channel limits, the rules and the check', async () => {
    render(<ConversionsPanel channel="amazon" />)
    expect(await screen.findByText('Hand Tools')).toBeInTheDocument()
    expect(screen.getByText(/groups up to two variations/)).toBeInTheDocument()
    expect(screen.getByText('Each as its own product · Split into separate families')).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'How products list' })).toBeInTheDocument()
    expect(screen.getByText('preview stub')).toBeInTheDocument()
    // The whole catalogue can't be set to "Don't list".
    expect(screen.queryByRole('button', { name: "Don't list" })).not.toBeInTheDocument()
  })

  it('saves the whole-catalogue rule', async () => {
    render(<ConversionsPanel channel="amazon" />)
    await screen.findByText('Hand Tools')
    fireEvent.click(screen.getByRole('button', { name: 'Each as its own product' }))
    fireEvent.change(screen.getByLabelText('Amazon product type'), { target: { value: ' wrench ' } })
    fireEvent.click(screen.getAllByRole('button', { name: 'Save' })[0])
    await waitFor(() => expect(writes('PUT')).toHaveLength(1))
    expect(bodyOf(writes('PUT')[0])).toEqual({ scope: 'channel', mode: 'standalone', channelCategory: 'wrench', settings: {} })
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Conversion saved.', 'success'))
  })

  it('adds a category rule that keeps the variant from being listed', async () => {
    render(<ConversionsPanel channel="amazon" />)
    await screen.findByText('Hand Tools')
    const add = await screen.findByLabelText('Add a category rule…')
    // A category that already has a rule isn't offered again.
    await waitFor(() => expect(add.querySelectorAll('option')).toHaveLength(1))
    fireEvent.change(add, { target: { value: 'c2' } })
    fireEvent.change(screen.getByRole('combobox', { name: 'How products list' }), { target: { value: 'exclude' } })
    fireEvent.change(screen.getAllByLabelText("Variations that don't fit")[1], { target: { value: 'standalone' } })
    fireEvent.click(screen.getAllByRole('button', { name: 'Save' })[1])
    await waitFor(() => expect(writes('PUT')).toHaveLength(1))
    expect(bodyOf(writes('PUT')[0])).toEqual({ scope: 'category', categoryId: 'c2', mode: 'exclude', channelCategory: null, settings: { overflow: 'standalone' } })
  })

  it('adds a product rule from the search', async () => {
    render(<ConversionsPanel channel="amazon" />)
    await screen.findByText('Hand Tools')
    fireEvent.click(screen.getByRole('button', { name: 'Search a product to override…' }))
    expect(screen.getByText('Ring Spanner')).toBeInTheDocument()
    fireEvent.change(screen.getByRole('combobox', { name: 'How products list' }), { target: { value: 'family' } })
    fireEvent.click(screen.getAllByRole('button', { name: 'Save' })[1])
    await waitFor(() => expect(writes('PUT')).toHaveLength(1))
    expect(bodyOf(writes('PUT')[0])).toMatchObject({ scope: 'product', productId: 'p9', mode: 'family' })
  })

  it('edits a rule in place, keeping the settings it does not show', async () => {
    fetchMock.mockImplementation(async (url: string, init?: any) => {
      if (init?.method) return ok({ ok: true })
      if (url.startsWith('/api/categories')) return ok({ categories })
      return ok({ ...payload, rules: [{ ...categoryRule, settings: { overflow: 'split', axisMap: { size: 'size' } } }] })
    })
    render(<ConversionsPanel channel="amazon" />)
    await screen.findByText('Hand Tools')
    fireEvent.click(screen.getByRole('button', { name: 'Edit rule' }))
    fireEvent.change(screen.getByRole('combobox', { name: 'How products list' }), { target: { value: 'split' } })
    fireEvent.click(screen.getAllByRole('button', { name: 'Save' })[1])
    await waitFor(() => expect(writes('PUT')).toHaveLength(1))
    expect(bodyOf(writes('PUT')[0])).toEqual({ scope: 'category', categoryId: 'c1', mode: 'split', channelCategory: null, settings: { overflow: 'split', axisMap: { size: 'size' } } })
  })

  it('removes a rule after confirming, and not without', async () => {
    render(<ConversionsPanel channel="amazon" />)
    await screen.findByText('Hand Tools')
    confirm.mockResolvedValueOnce(false)
    fireEvent.click(screen.getByRole('button', { name: 'Remove rule' }))
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1))
    expect(writes('DELETE')).toHaveLength(0)
    fireEvent.click(screen.getByRole('button', { name: 'Remove rule' }))
    await waitFor(() => expect(writes('DELETE')).toHaveLength(1))
    expect(writes('DELETE')[0][0]).toBe('/api/admin/channels/amazon/conversions?id=r1')
    expect(confirm).toHaveBeenLastCalledWith(expect.objectContaining({ message: 'Hand Tools goes back to the rule above it.', variant: 'danger' }))
  })

  it('shows a save error', async () => {
    render(<ConversionsPanel channel="amazon" />)
    await screen.findByText('Hand Tools')
    fetchMock.mockImplementation(async () => ({ ok: false, json: async () => ({ error: 'A whole-catalogue rule cannot exclude.' }) }))
    fireEvent.click(screen.getAllByRole('button', { name: 'Save' })[0])
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('A whole-catalogue rule cannot exclude.', 'error'))
  })

  it('is read-only without the write scope', async () => {
    canWrite = false
    render(<ConversionsPanel channel="myntra" />)
    await screen.findByText('Hand Tools')
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit rule' })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Add a category rule…')).not.toBeInTheDocument()
    expect(screen.getByText('As a family')).toBeInTheDocument()
  })

  it('shows the load error', async () => {
    fetchMock.mockImplementation(async () => ({ ok: false, json: async () => ({ error: 'Connect the account first.' }) }))
    render(<ConversionsPanel channel="flipkart" />)
    expect(await screen.findByText('Connect the account first.')).toBeInTheDocument()
  })
})
