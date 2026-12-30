import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const showToast = vi.fn()
vi.mock('@/contexts/ToastContext', () => ({ useToastOptional: () => ({ showToast }), useToast: () => ({ showToast }) }))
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

import SheetImport from '@/components/admin/barcodes/SheetImport'

const ok = (data: unknown) => ({ ok: true, json: async () => data })

describe('SheetImport', () => {
  let fetchMock: ReturnType<typeof vi.fn<(...a: any[]) => any>>
  beforeEach(() => {
    showToast.mockReset()
    fetchMock = vi.fn<(...a: any[]) => any>().mockImplementation(async (_u: string, init?: any) => {
      if (init?.body instanceof FormData) return ok({ headers: ['Model', 'Barcode'], suggested: { part: 'Model', ean: 'Barcode' }, rows: [{ Model: 'A-1', Barcode: '4006381333931' }] })
      const b = JSON.parse(init.body)
      if (b.action === 'preview') return ok({ preview: { total: 1, matched: [{ row: 0, ean: '4006381333931', unit: { productName: 'Spanner', label: '', sku: 'S' } }], invalid: [], duplicates: [], taken: [], ambiguous: [], notFound: [] } })
      return ok({ applied: 1, skipped: 0 })
    })
    vi.stubGlobal('fetch', fetchMock)
  })

  it('uploads, suggests columns, previews and applies', async () => {
    const onApplied = vi.fn()
    render(<SheetImport onApplied={onApplied} />)
    fireEvent.change(screen.getByLabelText('Brand EAN sheet file'), { target: { files: [new File(['x'], 'sheet.csv')] } })
    expect(await screen.findByLabelText('EAN column')).toHaveValue('Barcode')
    fireEvent.click(screen.getByRole('button', { name: 'Preview matches' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Save 1 barcodes' }))
    await waitFor(() => expect(onApplied).toHaveBeenCalled())
    expect(showToast).toHaveBeenCalledWith('1 barcodes saved, 0 skipped.', 'success')
    const sent = fetchMock.mock.calls.map(c => c[1]?.body).filter((b: any) => typeof b === 'string').map((b: string) => JSON.parse(b))
    expect(sent[0].rows[0]).toEqual({ part: 'A-1', sku: null, ean: '4006381333931' })
  })
})
