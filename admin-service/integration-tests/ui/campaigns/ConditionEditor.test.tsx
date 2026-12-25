import { describe, it, expect, vi, beforeEach } from 'vitest'
import { useState } from 'react'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { CONDITION_FIELDS, defaultCondition, type Condition, type ConditionField } from '@/lib/campaigns/scenario-builder'

let region: any
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/contexts/StoreConfigContext')>()
  return { ...actual, useStoreConfig: () => ({ ...actual.useStoreConfig(), region }) }
})

import ConditionEditor from '@admin/app/(admin)/admin/campaigns/scenarios/new/_components/ConditionEditor'

function Harness({ field }: { field: ConditionField }) {
  const [c, setC] = useState<Condition>(() => defaultCondition(field))
  return (
    <>
      <ConditionEditor condition={c} onChange={setC} />
      <pre data-testid="cond">{JSON.stringify(c)}</pre>
    </>
  )
}
const cond = () => JSON.parse(screen.getByTestId('cond').textContent!)

describe('ConditionEditor', () => {
  beforeEach(() => {
    region = undefined
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ campaigns: [{ kind: 'welcome', name: 'Welcome series' }] }) })))
  })

  it.each(CONDITION_FIELDS.map(f => f.field))('renders controls for %s', field => {
    const { container } = render(<Harness field={field} />)
    expect(container.querySelector('button, input')).not.toBeNull()
  })

  it('offers only the date ops a field allows', () => {
    render(<Harness field="signed_up" />)
    fireEvent.click(screen.getByRole('combobox', { name: 'When' }))
    expect(screen.getByRole('option', { name: 'Anniversary today' })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: 'Never' })).not.toBeInTheDocument()
  })

  it('switches a date rule to between and back', () => {
    render(<Harness field="last_order" />)
    fireEvent.click(screen.getByRole('combobox', { name: 'When' }))
    fireEvent.click(screen.getByRole('option', { name: 'Between dates' }))
    expect(cond().date.op).toBe('between')
    fireEvent.click(screen.getByRole('combobox', { name: 'When' }))
    fireEvent.click(screen.getByRole('option', { name: 'Never' }))
    expect(cond().date).toEqual({ op: 'never' })
  })

  it('edits the number and unit of a relative date', () => {
    render(<Harness field="signed_up" />)
    fireEvent.change(screen.getByDisplayValue('30'), { target: { value: '12' } })
    fireEvent.click(screen.getByRole('combobox', { name: 'Unit' }))
    fireEvent.click(screen.getByRole('option', { name: 'Hours' }))
    expect(cond().date).toMatchObject({ op: 'in_last', n: 12, unit: 'hours' })
  })

  it('switches a number rule to between', () => {
    render(<Harness field="order_count" />)
    fireEvent.click(screen.getByRole('combobox', { name: 'Is' }))
    fireEvent.click(screen.getByRole('option', { name: 'Between' }))
    expect(cond().num).toMatchObject({ op: 'between', min: 1 })
    expect(screen.getByText('From')).toBeInTheDocument()
    expect(screen.getByText('To')).toBeInTheDocument()
  })

  it('sets and clears the optional time window', () => {
    render(<Harness field="total_spent" />)
    const input = screen.getByRole('spinbutton', { name: /In the last/ })
    fireEvent.change(input, { target: { value: '90' } })
    expect(cond().within).toBe(90)
    fireEvent.change(input, { target: { value: '' } })
    expect(cond().within).toBeUndefined()
  })

  it('toggles chips for fixed value lists', () => {
    render(<Harness field="order_status" />)
    expect(screen.getByRole('button', { name: 'Delivered' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'Shipped' }))
    expect(cond().values).toEqual(['delivered', 'shipped'])
  })

  it('adds states as removable chips', () => {
    render(<Harness field="location" />)
    fireEvent.click(screen.getByRole('combobox', { name: 'States' }))
    fireEvent.click(screen.getByRole('option', { name: 'Kerala' }))
    expect(cond().states).toEqual(['Kerala'])
    fireEvent.click(screen.getByRole('button', { name: 'Remove Kerala' }))
    expect(cond().states).toEqual([])
  })

  it('keeps only digits in the pincode prefix', () => {
    render(<Harness field="location" />)
    fireEvent.change(screen.getByRole('textbox', { name: 'Pincode starts with' }), { target: { value: '68a2' } })
    expect(cond().pincodePrefix).toBe('682')
  })

  it('takes a postcode with letters and leaves out the Indian choices abroad', () => {
    region = { country: 'GB', currency: 'GBP', timeZone: 'Europe/London', isIndia: false }
    const { unmount } = render(<Harness field="location" />)
    expect(screen.queryByRole('combobox', { name: 'States' })).not.toBeInTheDocument()
    fireEvent.change(screen.getByRole('textbox', { name: 'Pincode starts with' }), { target: { value: 'sw1a 1' } })
    expect(cond().postcodePrefix).toBe('SW1A1')
    unmount()
    render(<Harness field="payment_status" />)
    expect(screen.getByRole('button', { name: 'Paid' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /COD/i })).not.toBeInTheDocument()
  })

  it('switches the birthday question', () => {
    render(<Harness field="birthday" />)
    fireEvent.click(screen.getByRole('combobox', { name: 'When' }))
    fireEvent.click(screen.getByRole('option', { name: 'Is in a month' }))
    expect(cond()).toMatchObject({ when: 'month' })
    expect(screen.getByRole('combobox', { name: 'Month' })).toBeInTheDocument()
  })

  it('flips phone verification', () => {
    render(<Harness field="phone_verified" />)
    fireEvent.click(screen.getByRole('button', { name: 'Not verified' }))
    expect(cond().value).toBe(false)
  })

  it('toggles the wishlist back-in-stock flag', () => {
    render(<Harness field="wishlist" />)
    fireEvent.click(screen.getByRole('checkbox', { name: 'An item is back in stock' }))
    expect(cond().backInStock).toBe(true)
  })

  it('loads campaign kinds as chips for campaign activity', async () => {
    render(<Harness field="email_activity" />)
    fireEvent.click(await screen.findByRole('button', { name: 'Welcome series' }))
    await waitFor(() => expect(cond().kinds).toEqual(['welcome']))
  })

  it('sets the health metric', () => {
    render(<Harness field="health_score" />)
    fireEvent.click(screen.getByRole('combobox', { name: 'Score' }))
    fireEvent.click(screen.getByRole('option', { name: 'Recency' }))
    expect(cond().metric).toBe('recency_score')
  })
})
