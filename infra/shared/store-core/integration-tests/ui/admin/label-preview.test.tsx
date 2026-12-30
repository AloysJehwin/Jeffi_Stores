import { describe, it, expect, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import {
  BatchSerialPreview,
  CodesToggle,
  LABEL_NOTES,
  LabelPreview,
  fmtPrice,
  previewActionUrl,
} from '@/components/admin/label-preview'
import { LABEL_SIZES, MM, SHEET_STOCK } from '@/lib/documents/label-sizes'

const product = {
  name: 'Blue Shirt',
  variant_name: 'Large',
  sku: 'SH-001',
  brand_name: 'Acme',
  mrp: 200,
  price_ex_gst: 100,
  gst_percentage: 18,
}
const longSku = 'AB-CD-EF-GH-IJ-KL-MN-OP-QR-ST-UV-WX'
const sizes = ['30x20', '80x20', '30x50', '40x60', '50x50', 'shelf-card']

const spec = (size: string) => LABEL_SIZES.find(s => s.size === size)!
// Names may wrap onto several lines, so compare against everything printed.
const printed = (container: HTMLElement) =>
  Array.from(container.querySelectorAll('svg text'), t => t.textContent).join(' ')

describe('fmtPrice', () => {
  it('formats whole rupees and blanks empty values', () => {
    expect(fmtPrice(1299.6)).toBe('Rs. 1300')
    expect(fmtPrice(0)).toBe('')
    expect(fmtPrice(null)).toBe('')
    expect(fmtPrice(undefined)).toBe('')
  })

  it("prints another currency's sign and decimals, and keeps rupees as they were", () => {
    expect(fmtPrice(1299.6, 'EUR')).toBe('€1299.60')
    expect(fmtPrice(1299.6, 'CHF')).toBe('CHF 1299.60')
    expect(fmtPrice(1299.6, 'INR')).toBe('Rs. 1300')
    expect(fmtPrice(0, 'EUR')).toBe('')
  })
})

describe('previewActionUrl', () => {
  it('builds the quick-action link the QR Action label encodes', () => {
    expect(previewActionUrl('p1', 'v1')).toContain('/admin/dashboard?scan_pid=p1&scan_vid=v1')
    expect(previewActionUrl()).toContain('scan_pid=00000000-0000-0000-0000-000000000000')
  })
})

describe('CodesToggle', () => {
  it('marks the current choice and reports a new one', () => {
    const onChange = vi.fn()
    render(<CodesToggle value="both" onChange={onChange} />)
    expect(screen.getByRole('button', { name: 'Barcode + QR' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'QR' }))
    expect(onChange).toHaveBeenCalledWith('qr')
  })
})

describe('LabelPreview', () => {
  it.each(sizes)('prints product, variant, SKU and price on %s', size => {
    const { container } = render(<LabelPreview size={spec(size)} product={product} scale={3} showPrice />)
    for (const value of ['Blue Shirt', 'Large', 'SH-001', 'Rs. 118.00']) expect(printed(container)).toContain(value)
  })

  it.each(sizes)('leaves the price off %s when showPrice is off', size => {
    const { container } = render(<LabelPreview size={spec(size)} product={product} scale={3} showPrice={false} />)
    expect(printed(container)).not.toContain('Rs.')
  })

  it('takes the thermal size from the spec and the sheet size from the stock', () => {
    const thermal = render(<LabelPreview size={spec('40x60')} product={product} scale={2} showPrice />)
    expect(thermal.container.querySelector('svg')).toHaveAttribute('width', String(Math.round(60 * MM * 2)))
    const sheet = render(<LabelPreview size={spec('40x60')} product={product} scale={2} showPrice sheet />)
    expect(sheet.container.querySelector('svg')).toHaveAttribute(
      'width',
      String(Math.round(SHEET_STOCK['40x60'].labelW * MM * 2))
    )
  })

  it('says when the SKU is too long for a barcode', () => {
    render(<LabelPreview size={spec('30x20')} product={{ ...product, sku: longSku }} scale={3} showPrice={false} />)
    expect(screen.getByText(LABEL_NOTES['barcode-omitted'])).toBeInTheDocument()
  })

  it('prints a QR instead when only a barcode was asked for and none fits', () => {
    render(
      <LabelPreview size={spec('30x20')} product={{ ...product, sku: longSku }} scale={3} showPrice={false} codes="barcode" />
    )
    expect(screen.getByText(LABEL_NOTES['barcode-replaced'])).toBeInTheDocument()
  })

  it('gives no barcode note on a QR-only label', () => {
    const { container } = render(
      <LabelPreview size={spec('30x20')} product={{ ...product, sku: longSku }} scale={3} showPrice={false} codes="qr" />
    )
    expect(container.querySelector('p')).toBeNull()
  })

  it('falls back to placeholder content without a product and omits the price', () => {
    const { container } = render(<LabelPreview size={spec('40x60')} product={null} scale={3} showPrice />)
    expect(printed(container)).toContain('Product Name')
    expect(printed(container)).toContain('SKU-001')
    expect(printed(container)).not.toContain('Rs.')
  })

  it('renders nothing for an unknown size', () => {
    const { container } = render(
      <LabelPreview size={{ ...spec('40x60'), size: 'weird' as any }} product={product} scale={3} showPrice />
    )
    expect(container.firstChild).toBeNull()
  })
})

describe('BatchSerialPreview', () => {
  const size = spec('40x60')

  it('batch mode lists LOT, EXP and QTY', () => {
    const { container } = render(
      <BatchSerialPreview
        size={size}
        mode="batch"
        scale={3}
        batch={{ productName: 'Syrup', variantName: '100ml', sku: 'SY-1', lotNumber: 'LOT-7', expiryDate: '2027-01-02', quantity: 24 }}
      />
    )
    for (const value of ['Syrup', '100ml', 'LOT: LOT-7', 'EXP: 2027-01-02', 'QTY: 24']) {
      expect(printed(container)).toContain(value)
    }
  })

  it('batch mode without data shows placeholders', () => {
    const { container } = render(<BatchSerialPreview size={size} mode="batch" scale={3} batch={null} />)
    expect(printed(container)).toContain('Product Name')
    expect(printed(container)).toContain('LOT-0001')
  })

  it('batch mode barcodes the SKU when there is no lot', () => {
    const { container } = render(
      <BatchSerialPreview size={size} mode="batch" scale={3} batch={{ productName: 'P', sku: 'SKU-9' }} />
    )
    expect(printed(container)).toContain('SKU-9')
  })

  it('serial mode lists SKU, LOT and a bold serial number', () => {
    const { container } = render(
      <BatchSerialPreview
        size={size}
        mode="serial"
        scale={3}
        serial={{ productName: 'Laptop', sku: 'LP-1', serialNumber: 'SN-123', lotNumber: 'L9' }}
      />
    )
    expect(screen.getByText('SKU: LP-1')).toBeInTheDocument()
    expect(screen.getByText('LOT: L9')).toBeInTheDocument()
    expect(screen.getByText('S/N: SN-123')).toHaveAttribute('font-weight', '700')
    expect(container.querySelector('svg')).not.toBeNull()
  })

  it('serial mode without data shows a placeholder serial', () => {
    const { container } = render(<BatchSerialPreview size={size} mode="serial" scale={3} serial={null} />)
    expect(printed(container)).toContain('S/N: SN-0001')
  })
})
