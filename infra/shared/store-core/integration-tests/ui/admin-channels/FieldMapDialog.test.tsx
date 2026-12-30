import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const showToast = vi.fn()
vi.mock('@/contexts/ToastContext', () => ({ useToastOptional: () => ({ showToast }), useToast: () => ({ showToast }) }))
let canWrite = true
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => canWrite }))
vi.mock('@/components/admin/AdminSelect', () => ({
  default: ({ value, options, onChange, label, ariaLabel }: any) => (
    <select aria-label={label ?? ariaLabel} value={value} onChange={e => onChange(e.target.value)}>
      <option value="">-</option>
      {options.map((o: any) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  ),
}))
vi.mock('@/components/admin/channels/ConversionsPreview', () => ({
  ProductSearch: ({ onPick, placeholder }: any) => (
    <button type="button" onClick={() => onPick({ id: 'p9', name: 'Mid Clamp', sku: 'MC-1' })}>
      {placeholder}
    </button>
  ),
}))

import { FieldMapButton } from '@/components/admin/channels/FieldMapDialog'

const field = (name: string, over: Record<string, unknown> = {}) => ({ name, label: name, required: false, conditional: false, options: null, strict: false, kind: 'text', mode: 'map', ...over })
const ours = [
  { key: 'brand', label: 'Brand', group: 'identity' },
  { key: 'attr:colour', label: 'Colour', group: 'attribute' },
  { key: 'spec:Finish', label: 'Spec: Finish', group: 'spec' },
]
const screenOf = (cat: string | null, over: Record<string, unknown> = {}) => ({
  channel: 'myntra',
  channelCategories: ['Hand Tools'],
  categorySummaries: [{ name: 'Hand Tools', mapped: 1, total: 2 }],
  channelCategory: cat,
  fields: cat ? [field('Brand', { required: true }), field('Colour', { required: true }), field('Material'), field('SKU', { mode: 'standard' })] : null,
  ours,
  rows: [],
  defaults: {},
  suggestions: { Colour: ['attr:colour'] },
  templateColumns: { Brand: 'brand' },
  ourCategories: [{ id: 'c1', name: 'Spanners' }],
  sample: null,
  ...over,
})
const ok = (data: unknown) => ({ ok: true, json: async () => data })
const pickRail = async (name: string) => fireEvent.click(await screen.findByRole('button', { name: new RegExp(name) }))
const rowButton = (name: string) => screen.getAllByRole('button').find(b => b.hasAttribute('aria-expanded') && b.textContent?.includes(name))!

describe('FieldMapDialog', () => {
  let fetchMock: ReturnType<typeof vi.fn<(...a: any[]) => any>>
  let current: Record<string, unknown> | null
  beforeEach(() => {
    canWrite = true
    current = null
    showToast.mockReset()
    fetchMock = vi.fn<(...a: any[]) => any>().mockImplementation(async (url: string, init?: any) => {
      if (init?.method) return ok({ ok: true })
      if (url.includes('productTypes=')) return ok({ productTypes: [{ name: 'HARDWARE_HANDLE', displayName: 'Hardware handle' }] })
      const cat = new URL(url, 'http://x').searchParams.get('channelCategory')
      return ok(current ?? screenOf(cat))
    })
    vi.stubGlobal('fetch', fetchMock)
  })

  it('opens from the settings icon and lists a template category with what it needs', async () => {
    render(<FieldMapButton channel="myntra" />)
    fireEvent.click(screen.getByRole('button', { name: 'Field map for Myntra' }))
    expect(await screen.findByText('Pick a category')).toBeInTheDocument()
    expect(screen.getByRole('navigation', { name: 'Categories' })).toBeInTheDocument()
    await pickRail('Hand Tools')
    expect(await screen.findByText('1 of 2 required fields mapped')).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith('/api/admin/channels/myntra/field-maps?channelCategory=Hand+Tools', expect.anything())
    expect(screen.getByText('Template column: brand')).toBeInTheDocument()
    expect(screen.getByText('Suggested: Colour')).toBeInTheDocument()
    expect(screen.queryByText('Material')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'All' }))
    expect(screen.getByText('Material')).toBeInTheDocument()
    // Standard fields are counted, not listed.
    expect(screen.queryByText('SKU')).not.toBeInTheDocument()
  })

  it('maps a field from the suggestion, a second source, a fixed value and a translation', async () => {
    render(<FieldMapButton channel="myntra" />)
    fireEvent.click(screen.getByRole('button', { name: 'Field map for Myntra' }))
    await pickRail('Hand Tools')
    await screen.findByText('Suggested: Colour')
    fireEvent.click(rowButton('Suggested: Colour'))
    expect(screen.getByRole('button', { name: '1. Colour' })).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Add one of your fields'), { target: { value: 'fin' } })
    fireEvent.click(await screen.findByRole('button', { name: /Spec: Finish/ }))
    fireEvent.change(screen.getByLabelText('Fixed value'), { target: { value: 'Silver' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add a translation' }))
    fireEvent.change(screen.getByLabelText('Your value'), { target: { value: 'SS' } })
    fireEvent.change(screen.getByLabelText('Their value'), { target: { value: 'Silver' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(fetchMock.mock.calls.some(c => c[1]?.method === 'PUT')).toBe(true))
    const put = fetchMock.mock.calls.find(c => c[1]?.method === 'PUT')!
    expect(put[0]).toBe('/api/admin/channels/myntra/field-maps')
    expect(JSON.parse(put[1].body)).toEqual({ channelCategory: 'Hand Tools', categoryId: null, field: 'Colour', sources: ['attr:colour', 'spec:Finish'], fixed: 'Silver', translations: { SS: 'Silver' } })
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Colour is mapped.', 'success'))
  })

  it('searches Amazon product types, shows a product example and puts a field back to the default', async () => {
    render(<FieldMapButton channel="amazon" />)
    fireEvent.click(screen.getByRole('button', { name: 'Field map for Amazon' }))
    fireEvent.change(await screen.findByLabelText('Search Amazon product types'), { target: { value: 'handle' } })
    current = screenOf('HARDWARE_HANDLE', {
      channel: 'amazon',
      fields: [field('color', { label: 'Colour', required: true })],
      rows: [{ id: 'r1', channelCategory: 'HARDWARE_HANDLE', categoryId: null, field: 'color', sources: ['spec:Finish'], fixed: null, translations: {} }],
      templateColumns: {},
      sample: { productId: 'p9', name: 'Mid Clamp', sku: 'MC-1', values: { color: 'Silver' } },
    })
    fireEvent.click(await screen.findByRole('button', { name: /Hardware handle/ }))
    expect(await screen.findByText('Would send: Silver')).toBeInTheDocument()
    expect(screen.getByText('Yours')).toBeInTheDocument()
    fireEvent.click(rowButton('Would send'))
    fireEvent.click(screen.getByRole('button', { name: 'Back to default' }))
    await waitFor(() => expect(fetchMock.mock.calls.some(c => c[1]?.method === 'DELETE')).toBe(true))
    expect(fetchMock.mock.calls.find(c => c[1]?.method === 'DELETE')![0]).toBe('/api/admin/channels/amazon/field-maps?channelCategory=HARDWARE_HANDLE&field=color')
  })

  it('is read-only without the write scope', async () => {
    canWrite = false
    render(<FieldMapButton channel="myntra" />)
    fireEvent.click(screen.getByRole('button', { name: 'Field map for Myntra' }))
    await pickRail('Hand Tools')
    await screen.findByText('Suggested: Colour')
    fireEvent.click(rowButton('Suggested: Colour'))
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Add one of your fields')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Add a category' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Upload template' })).not.toBeInTheDocument()
  })

  it('offers an upload on an empty channel only with the write scope', async () => {
    current = screenOf(null, { channelCategories: [], categorySummaries: [] })
    const { unmount } = render(<FieldMapButton channel="myntra" />)
    fireEvent.click(screen.getByRole('button', { name: 'Field map for Myntra' }))
    expect(await screen.findByText('No categories yet')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Upload template' })).toBeInTheDocument()
    unmount()
    canWrite = false
    render(<FieldMapButton channel="myntra" />)
    fireEvent.click(screen.getByRole('button', { name: 'Field map for Myntra' }))
    expect(await screen.findByText('No categories yet')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Upload template' })).not.toBeInTheDocument()
  })
})
