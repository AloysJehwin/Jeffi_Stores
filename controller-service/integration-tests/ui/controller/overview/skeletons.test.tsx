import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { CardLoading, KPI_LABELS, KpisLoading } from '@controller/app/(controller)/controller/_components/overview/skeletons'

describe('KpisLoading', () => {
  it('shows every real KPI label and is marked busy', () => {
    const { container } = render(<KpisLoading />)
    expect(KPI_LABELS).toHaveLength(8)
    for (const l of KPI_LABELS) expect(screen.getByText(l)).toBeInTheDocument()
    expect(container.firstElementChild).toHaveAttribute('aria-busy', 'true')
  })
})

describe('CardLoading', () => {
  it('shows the real title with row placeholders', () => {
    const { container } = render(<CardLoading title="Stores" rows={6} />)
    expect(screen.getByText('Stores')).toBeInTheDocument()
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull()
    expect(container.querySelectorAll('.space-y-3 > div')).toHaveLength(6)
  })

  it('defaults to four rows', () => {
    const { container } = render(<CardLoading title="X" />)
    expect(container.querySelectorAll('.space-y-3 > div')).toHaveLength(4)
  })

  it('draws a chart block instead of rows when chart is set', () => {
    const { container } = render(<CardLoading title="Platform revenue" chart className="xl:col-span-2" />)
    expect(screen.getByText('Platform revenue')).toBeInTheDocument()
    expect(container.querySelector('.space-y-3')).toBeNull()
    expect(container.querySelector('.h-44')).not.toBeNull()
  })
})
