import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { KPI_LABELS, KpisLoading, ProfitabilityLoading, StorePickerLoading } from '@controller/app/(controller)/controller/billing/_components/profitability/skeletons'
import { GROUPS } from '@controller/app/(controller)/controller/billing/_components/profitability/groups'

describe('KpisLoading', () => {
  it('shows every real KPI label and is marked busy', () => {
    const { container } = render(<KpisLoading />)
    expect(KPI_LABELS).toHaveLength(8)
    for (const l of KPI_LABELS) expect(screen.getByText(l)).toBeInTheDocument()
    expect(container.firstElementChild).toHaveAttribute('aria-busy', 'true')
  })
})

describe('KPI labels', () => {
  it('calls the cloud card Cloud', () => {
    expect(KPI_LABELS).toContain('Cloud')
    expect(KPI_LABELS).not.toContain('Cloud (AWS servers)')
  })
})

describe('StorePickerLoading', () => {
  it('is a placeholder block', () => {
    const { container } = render(<StorePickerLoading />)
    expect(container.firstElementChild).not.toBeNull()
  })
})

describe('ProfitabilityLoading', () => {
  const COMMON = ['Income vs spend', 'Where the money goes', 'Income by stream', 'Cash and income groups', 'Every expense', 'AI providers', 'AI spend by provider', 'AI spend by feature', 'Bills']

  it('shows the card titles, the KPI labels and the Profit by store card by default', () => {
    const { container } = render(<ProfitabilityLoading />)
    expect(container.firstElementChild).toHaveAttribute('aria-busy', 'true')
    for (const t of COMMON) expect(screen.getAllByText(t).length).toBeGreaterThan(0)
    for (const l of KPI_LABELS) expect(screen.getAllByText(l).length).toBeGreaterThan(0)
    expect(screen.getByText('Profit by store')).toBeInTheDocument()
    expect(screen.getByText(GROUPS.stores.title)).toBeInTheDocument()
    // Income and Spend are also KPI labels, so each appears twice.
    expect(screen.getAllByText(GROUPS.income.title)).toHaveLength(2)
    expect(screen.getAllByText(GROUPS.spend.title)).toHaveLength(2)
  })

  it('ends with the Bills card, for one store too', () => {
    const { container, unmount } = render(<ProfitabilityLoading />)
    const last = (c: HTMLElement) => Array.from(c.querySelectorAll('h3')).pop()
    expect(last(container)).toHaveTextContent('Bills')
    unmount()
    const one = render(<ProfitabilityLoading store />)
    expect(last(one.container)).toHaveTextContent('Bills')
  })

  it('leaves out the Profit by store card and its group label for one store', () => {
    render(<ProfitabilityLoading store />)
    expect(screen.queryByText('Profit by store')).toBeNull()
    expect(screen.queryByText(GROUPS.stores.title)).toBeNull()
    for (const t of COMMON) expect(screen.getAllByText(t).length).toBeGreaterThan(0)
  })
})
