import { describe, it, expect } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import LineChart, { niceMax } from '@admin/app/(admin)/admin/tasks/_components/dashboard/LineChart'

const dates = ['2026-06-01', '2026-06-02', '2026-06-03']
const lines = [
  { key: 'created', label: 'Created', color: '#3b82f6', values: [1, 4, 2] },
  { key: 'resolved', label: 'Resolved', color: '#10b981', values: [0, 2, 3], dashed: true },
]

describe('LineChart', () => {
  it('draws one line per series with a legend and an accessible name', () => {
    const { container } = render(<LineChart dates={dates} lines={lines} ariaLabel="Created and resolved" />)
    expect(screen.getByRole('img', { name: 'Created and resolved' })).toBeInTheDocument()
    expect(container.querySelectorAll('[data-line]')).toHaveLength(2)
    expect(screen.getByRole('list')).toHaveTextContent('Created')
    expect(screen.getByRole('list')).toHaveTextContent('Resolved')
  })

  it('shows the values of a day when stepped through with the arrow keys', () => {
    render(<LineChart dates={dates} lines={lines} ariaLabel="Chart" />)
    const chart = screen.getByRole('img', { name: 'Chart' })
    expect(chart).not.toHaveTextContent('2026')
    fireEvent.keyDown(chart, { key: 'ArrowRight' })
    fireEvent.keyDown(chart, { key: 'ArrowRight' })
    // The tooltip names the full day (with its year) and each series' value.
    expect(chart).toHaveTextContent('2026')
    expect(chart.querySelector('.pointer-events-none')).toHaveTextContent(/Created\s*4/)
    fireEvent.keyDown(chart, { key: 'Escape' })
    expect(chart).not.toHaveTextContent('2026')
  })

  it('niceMax rounds the axis up to 1, 2, 5 or 10 times a power of ten', () => {
    expect([0, 3, 7, 12, 180].map(niceMax)).toEqual([1, 5, 10, 20, 200])
  })
})
