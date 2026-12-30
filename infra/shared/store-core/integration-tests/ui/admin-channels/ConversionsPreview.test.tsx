import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

import ConversionsPreview from '@/components/admin/channels/ConversionsPreview'

const preview = {
  productId: 'p1',
  name: 'Ring Spanner',
  sku: 'RS-1',
  kind: 'hand_tool',
  categoryPath: ['Hand Tools', 'Spanners'],
  axes: [{ kind: 'size', label: 'Size', values: ['10 mm', '12 mm'] }],
  rule: {},
  productType: 'WRENCH',
  mode: 'family',
  groups: [
    {
      id: 'RS-1',
      linkId: null,
      standalone: false,
      axes: ['size'],
      fixed: [],
      theme: 'SIZE_NAME',
      units: [
        { key: 'p1:v1:', sku: 'V1', title: 'Acme Ring Spanner 10 mm', values: ['10 mm'], price: 50 },
        { key: 'p1:v2:', sku: 'V2', title: 'Acme Ring Spanner 12 mm', values: ['12 mm'], price: 60 },
      ],
    },
  ],
  notes: ['Colour merged into the size.'],
  issues: [
    { code: 'attr_missing', severity: 'warning', message: 'Add the material.', place: 'channels', field: 'material' },
    { code: 'hsn_missing', severity: 'error', message: 'Add the HSN code.', place: 'basics', field: 'hsn' },
  ],
}
const readiness = {
  products: 10,
  ready: 6,
  withWarnings: 2,
  blocked: 2,
  excluded: 0,
  units: 14,
  unitsBlocked: 3,
  gaps: [{ code: 'hsn_missing', field: 'hsn', severity: 'error', place: 'basics', example: 'Add the HSN code.', products: 2 }],
  blockedProducts: [{ productId: 'p7', name: 'Hex Bolt', sku: 'HB-1', errors: ['Add the HSN code.'] }],
}
const ok = (data: unknown) => ({ ok: true, json: async () => data })

describe('ConversionsPreview', () => {
  let fetchMock: ReturnType<typeof vi.fn<(...a: any[]) => any>>
  beforeEach(() => {
    fetchMock = vi.fn<(...a: any[]) => any>().mockImplementation(async (url: string) => {
      if (url.includes('?search=')) return ok({ products: [{ id: 'p1', name: 'Ring Spanner', sku: 'RS-1' }] })
      if (url.includes('?productId=')) return ok({ preview })
      if (url.includes('?readiness=1')) return ok({ readiness })
      return ok({})
    })
    vi.stubGlobal('fetch', fetchMock)
  })

  it('searches a product and shows how it converts, errors first', async () => {
    render(<ConversionsPreview channel="amazon" />)
    fireEvent.change(screen.getByLabelText('Search a product to see how it converts…'), { target: { value: 'ring' } })
    fireEvent.click(await screen.findByRole('button', { name: /Ring Spanner/ }))
    expect(await screen.findByText('Lists as 1 family.', { exact: false })).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith('/api/admin/channels/amazon/conversions?search=ring', expect.anything())
    expect(fetchMock).toHaveBeenCalledWith('/api/admin/channels/amazon/conversions?productId=p1', expect.anything())
    expect(screen.getByText(/Variations: Size\./)).toBeInTheDocument()
    expect(screen.getByText('SIZE_NAME')).toBeInTheDocument()
    expect(screen.getByText('Acme Ring Spanner 12 mm')).toBeInTheDocument()
    expect(screen.getByText('Colour merged into the size.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ring Spanner' })).toHaveAttribute('href', expect.stringContaining('/admin/products/edit/p1'))
    const issues = screen.getAllByRole('listitem').filter(li => /Add the/.test(li.textContent ?? ''))
    expect(issues.map(li => li.textContent)).toEqual(['FixAdd the HSN code.Basics', 'CheckAdd the material.Channels'])
  })

  it('does not search on one letter', async () => {
    render(<ConversionsPreview channel="amazon" />)
    fireEvent.change(screen.getByLabelText('Search a product to see how it converts…'), { target: { value: 'r' } })
    await new Promise(r => setTimeout(r, 300))
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('checks the catalogue', async () => {
    render(<ConversionsPreview channel="myntra" />)
    fireEvent.click(screen.getByRole('button', { name: 'Check catalogue' }))
    expect(await screen.findByText('of 10 products')).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith('/api/admin/channels/myntra/conversions?readiness=1', expect.anything())
    expect(screen.getByText('3 variants held back')).toBeInTheDocument()
    expect(screen.getByRole('cell', { name: /Add the HSN code/ })).toBeInTheDocument()
    expect(screen.getByText('Products missing something (1 shown)')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Hex Bolt' })).toHaveAttribute('href', expect.stringContaining('/admin/products/edit/p7'))
  })

  it('shows a failed check', async () => {
    fetchMock.mockResolvedValue({ ok: false, json: async () => ({}) })
    render(<ConversionsPreview channel="ajio" />)
    fireEvent.click(screen.getByRole('button', { name: 'Check catalogue' }))
    await waitFor(() => expect(screen.getByText('Could not check the catalogue')).toBeInTheDocument())
  })
})
