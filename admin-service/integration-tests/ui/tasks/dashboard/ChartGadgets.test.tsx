import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

vi.mock('@/components/ui/DatePicker', () => ({ formatDisplay: (v: string) => v }))

import { BurndownGadget, CreatedResolvedGadget, StatusGadget } from '@admin/app/(admin)/admin/tasks/_components/dashboard/ChartGadgets'

const payload = (over: Record<string, unknown> = {}) => ({ createdResolved: [], burndown: null, statusPie: [], ...over }) as any

describe('ChartGadgets', () => {
  it('CreatedResolvedGadget totals the period and draws both lines', () => {
    const data = payload({
      createdResolved: [
        { date: '2026-06-01', created: 2, resolved: 1 },
        { date: '2026-06-02', created: 3, resolved: 0 },
      ],
    })
    const { container } = render(<CreatedResolvedGadget data={data} days={7} />)
    expect(screen.getByText('Last 7 days')).toBeInTheDocument()
    expect(screen.getByText('5 created, 1 resolved')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: /5 created, 1 resolved/ })).toBeInTheDocument()
    expect(container.querySelectorAll('[data-line]')).toHaveLength(2)
  })

  it('CreatedResolvedGadget shows the empty state when nothing moved', () => {
    render(<CreatedResolvedGadget data={payload({ createdResolved: [{ date: '2026-06-01', created: 0, resolved: 0 }] })} days={30} />)
    expect(screen.getByText('No issues were created or resolved in this period.')).toBeInTheDocument()
  })

  it('BurndownGadget compares remaining with ideal for the active sprint', () => {
    const data = payload({
      burndown: {
        sprint: { id: 's1', name: 'Sprint 4', startDate: '2026-06-01', endDate: '2026-06-14' },
        points: [
          { date: '2026-06-01', remaining: 20, ideal: 20 },
          { date: '2026-06-02', remaining: 18, ideal: 18.5 },
        ],
      },
    })
    const { container } = render(<BurndownGadget data={data} />)
    expect(screen.getByText('Sprint 4')).toBeInTheDocument()
    expect(screen.getByText('2026-06-01 – 2026-06-14')).toBeInTheDocument()
    expect(screen.getByText('18 of 20 left')).toBeInTheDocument()
    expect(container.querySelector('[data-line="ideal"] polyline')).toHaveAttribute('stroke-dasharray', '4 3')
  })

  it('BurndownGadget explains there is no active sprint', () => {
    render(<BurndownGadget data={payload()} />)
    expect(screen.getByText(/No active sprint/)).toBeInTheDocument()
  })

  it('StatusGadget splits issues by category', () => {
    render(<StatusGadget data={payload({ statusPie: [{ category: 'todo', count: 3 }, { category: 'done', count: 1 }] })} days={30} />)
    expect(screen.getByText('To do: 3')).toBeInTheDocument()
    expect(screen.getByText('Done: 1')).toBeInTheDocument()
    expect(screen.getByText('Open, plus done in the last 30 days')).toBeInTheDocument()
  })

  it('every gadget shows a skeleton until data arrives', () => {
    render(
      <>
        <CreatedResolvedGadget data={null} days={30} />
        <BurndownGadget data={null} />
        <StatusGadget data={null} days={30} />
      </>,
    )
    expect(screen.getAllByTestId('gadget-loading')).toHaveLength(3)
  })
})
