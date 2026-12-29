import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import SourceBadge from '@/components/admin/barcodes/SourceBadge'

describe('SourceBadge', () => {
  it('names the source of a barcode', () => {
    render(<SourceBadge source="scan" />)
    expect(screen.getByText('Scanned')).toBeInTheDocument()
  })
  it('falls back to unknown', () => {
    render(<SourceBadge source={null} />)
    expect(screen.getByText('Unknown source')).toBeInTheDocument()
  })
})
