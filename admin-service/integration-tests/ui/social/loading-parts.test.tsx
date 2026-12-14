import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

vi.mock('@/components/admin/kit/skeleton', () => ({
  Sk: () => <div data-testid="sk" />,
  LoadingKpis: ({ labels }: any) => <div>{labels.map((l: string) => <span key={l}>kpi:{l}</span>)}</div>,
  LoadingSection: ({ title, children }: any) => <section><h3>{title}</h3>{children}</section>,
  LoadingTable: ({ columns }: any) => <div>{columns.map((c: string) => <span key={c}>col:{c}</span>)}</div>,
}))

import { CalendarGridLoading, CardsLoading, InsightsLoading } from '@/components/admin/social/loading-parts'

describe('social loading parts', () => {
  it('CardsLoading renders the requested number of cards', () => {
    render(<CardsLoading count={3} />)
    expect(screen.getAllByTestId('sk')).toHaveLength(3)
  })

  it('CalendarGridLoading shows the weekday headings', () => {
    render(<CalendarGridLoading />)
    expect(screen.getAllByText(/^Mon/).length).toBeGreaterThan(0)
  })

  it('InsightsLoading lays out the KPIs and both tables', () => {
    render(<InsightsLoading />)
    expect(screen.getByText('kpi:Revenue')).toBeInTheDocument()
    expect(screen.getByText('By network')).toBeInTheDocument()
    expect(screen.getByText('Top posts')).toBeInTheDocument()
  })
})
