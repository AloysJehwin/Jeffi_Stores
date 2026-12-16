import { describe, it, expect, vi, beforeEach } from 'vitest'
import { useState } from 'react'
import { render, screen, fireEvent } from '@testing-library/react'
import { emptyScenarioSpec, type ScenarioSpec } from '@/lib/campaigns/scenario-builder'

import ScenarioFilterBuilder from '@admin/app/(admin)/admin/campaigns/scenarios/new/_components/ScenarioFilterBuilder'

function Harness({ init }: { init?: ScenarioSpec }) {
  const [v, setV] = useState(init ?? emptyScenarioSpec())
  return (
    <>
      <ScenarioFilterBuilder value={v} onChange={setV} />
      <pre data-testid="spec">{JSON.stringify(v)}</pre>
    </>
  )
}
const spec = () => JSON.parse(screen.getByTestId('spec').textContent!)
function add(label: string) {
  fireEvent.click(screen.getByRole('combobox', { name: 'Add a condition' }))
  fireEvent.click(screen.getByRole('option', { name: label }))
}

describe('ScenarioFilterBuilder', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ campaigns: [] }) })))
  })

  it('starts empty and describes every opted-in customer', () => {
    render(<Harness />)
    expect(screen.getByText(/No conditions yet/)).toBeInTheDocument()
    expect(screen.getByText('Every customer who accepts marketing.')).toBeInTheDocument()
  })

  it('adds a condition from the grouped picker and updates the summary', () => {
    render(<Harness />)
    add('Number of orders')
    expect(spec().groups[0].conditions[0]).toMatchObject({ field: 'order_count', num: { op: 'gte', n: 1 } })
    expect(screen.getByText(/Customers who placed at least 1 paid orders/)).toBeInTheDocument()
  })

  it('toggles is / is not and reflects it in the summary', () => {
    render(<Harness />)
    add('Number of orders')
    fireEvent.click(screen.getByRole('button', { name: 'Is not' }))
    expect(spec().groups[0].conditions[0].negate).toBe(true)
    expect(screen.getByText(/not \(placed at least 1 paid orders\)/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Is' }))
    expect(spec().groups[0].conditions[0].negate).toBeUndefined()
  })

  it('switches a group between match all and match any', () => {
    render(<Harness />)
    add('Number of orders')
    add('Signed up')
    fireEvent.click(screen.getByRole('button', { name: 'Match any of these' }))
    expect(spec().groups[0].match).toBe('any')
    expect(screen.getByRole('button', { name: 'Match any of these' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText(/ or /, { selector: 'p' })).toBeInTheDocument()
  })

  it('adds and removes groups', () => {
    render(<Harness />)
    expect(screen.queryByRole('button', { name: /Remove group/ })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Add another group' }))
    expect(screen.getByText('Group 2')).toBeInTheDocument()
    expect(spec().groups).toHaveLength(2)
    fireEvent.click(screen.getByRole('button', { name: 'Remove group 2' }))
    expect(spec().groups).toHaveLength(1)
  })

  it('switches a date rule to between and keeps valid dates', () => {
    render(<Harness />)
    add('Signed up')
    fireEvent.click(screen.getByRole('combobox', { name: 'When' }))
    fireEvent.click(screen.getByRole('option', { name: 'Between dates' }))
    const d = spec().groups[0].conditions[0].date
    expect(d.op).toBe('between')
    expect(d.from <= d.to).toBe(true)
  })

  it('toggles value chips', () => {
    render(<Harness />)
    add('Sign-up method')
    expect(spec().groups[0].conditions[0].values).toEqual(['google'])
    fireEvent.click(screen.getByRole('button', { name: 'Email' }))
    expect(spec().groups[0].conditions[0].values).toEqual(['google', 'email'])
    fireEvent.click(screen.getByRole('button', { name: 'Google' }))
    expect(spec().groups[0].conditions[0].values).toEqual(['email'])
  })

  it('removes a condition', () => {
    render(<Harness />)
    add('Number of orders')
    fireEvent.click(screen.getByRole('button', { name: 'Remove condition: Number of orders' }))
    expect(spec().groups[0].conditions).toHaveLength(0)
  })

  it('shows a warning for a rule with nothing picked', () => {
    render(<Harness />)
    add('Sign-up method')
    fireEvent.click(screen.getByRole('button', { name: 'Google' }))
    expect(screen.getByText(/1 condition has nothing picked yet/)).toBeInTheDocument()
  })

  it('turns product selection on and off', () => {
    render(<Harness />)
    expect(spec().products).toBeNull()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Show products in the email' }))
    expect(spec().products).toEqual({ pick: 'featured', limit: 6 })
    expect(screen.getByRole('combobox', { name: 'Which products' })).toBeInTheDocument()
    expect(screen.getByText(/The email shows 6 featured products/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('checkbox', { name: 'In stock only' }))
    expect(spec().products.inStockOnly).toBe(true)
    fireEvent.click(screen.getByRole('checkbox', { name: 'Show products in the email' }))
    expect(spec().products).toBeNull()
  })
})
