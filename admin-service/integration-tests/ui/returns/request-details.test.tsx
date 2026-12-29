import type { ReactNode } from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import { asAdmin } from '../_support'

vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))

import { RequestDetails, useRequestDetails, type RequestDetailRow } from '@admin/app/(admin)/admin/returns/_components/request-details'
import { useCardDetails } from '@/components/admin/kit/card-details'
import { ListColumnsProvider } from '@/components/admin/kit/own-columns'

type Row = RequestDetailRow & { id: string }
const REASONS = { defective: 'defective', wrong_item: 'wrongItem' }
const row = (over: Partial<Row> = {}): Row => ({
  id: 'q1',
  reason: 'defective',
  first_name: 'Asha',
  last_name: 'Rao',
  user_email: 'asha@x.test',
  rvp_awb_number: 'RVP123',
  rvp_created_at: '2026-03-02T10:00:00Z',
  return_tracking_number: null,
  received_at: '2026-03-05T10:00:00Z',
  ...over,
})

function Cards({ rows, list = 'returns', replacement = false }: { rows: Row[]; list?: string; replacement?: boolean }) {
  const details = useCardDetails({ list, details: useRequestDetails<Row>(REASONS, replacement), rows, id: r => r.id })
  return (
    <>
      {rows.map(r => (
        <article key={r.id} aria-label={r.id}>
          <RequestDetails row={r} details={details} />
        </article>
      ))}
    </>
  )
}
const blocks = (card: string) => Array.from(screen.getByRole('article', { name: card }).querySelectorAll('[data-card-detail]')).map(b => b.getAttribute('data-card-detail'))
const chosen = (columns: string[], ui: ReactNode) => (
  <ListColumnsProvider initial={{ choices: { returns: columns }, meta: { returns: [{ key: 'units', label: 'units', format: 'number', sortable: true }] } }}>{ui}</ListColumnsProvider>
)

describe('return and replacement card details', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ values: { q1: { units: 2 } } }) })))
  })

  it("show a card's details in their order, each only where the card has it", () => {
    render(asAdmin(<Cards rows={[row(), row({ id: 'q2', reason: 'lost_parcel', first_name: '', last_name: '', customer_name: null, rvp_awb_number: null, return_tracking_number: 'TR-9', received_at: null })]} />))
    expect(blocks('q1')).toEqual(['customer', 'reason', 'pickup_awb', 'received_at'])
    const first = within(screen.getByRole('article', { name: 'q1' }))
    expect(first.getByText('Asha Rao')).toBeInTheDocument()
    expect(first.getByText('asha@x.test')).toBeInTheDocument()
    expect(first.getByText('Defective')).toBeInTheDocument()
    expect(first.getByText('RVP123')).toBeInTheDocument()
    expect(first.getByText('RVP AWB')).toBeInTheDocument()
    expect(blocks('q2')).toEqual(['customer', 'reason', 'tracking'])
    const second = within(screen.getByRole('article', { name: 'q2' }))
    expect(second.getByText('Unknown')).toBeInTheDocument()
    expect(second.getByText('lost_parcel')).toBeInTheDocument()
    expect(second.getByText('TR-9')).toBeInTheDocument()
    expect(vi.mocked(fetch)).not.toHaveBeenCalled()
  })

  it('add the replacement order on a replacement card', () => {
    render(asAdmin(<Cards list="replacements" replacement rows={[row({ replacement_order_id: 'o9', replacement_order_number: 'R-9' }), row({ id: 'q2' })]} />))
    expect(blocks('q1')).toEqual(['customer', 'reason', 'pickup_awb', 'received_at', 'replacement_order'])
    expect(screen.getByRole('link', { name: '#R-9' }).getAttribute('href')).toContain('/admin/orders/o9/view')
    expect(blocks('q2')).not.toContain('replacement_order')
  })

  it('follow the column menu: hidden, moved, and an added column with its value', async () => {
    render(asAdmin(chosen(['received_at', 'customer', '-reason', 'pickup_awb', 'tracking', '+units'], <Cards rows={[row()]} />)))
    await waitFor(() => expect(within(screen.getByRole('article', { name: 'q1' })).getByText('2')).toBeInTheDocument())
    expect(blocks('q1')).toEqual(['received_at', 'customer', 'pickup_awb', '+units'])
    expect(screen.getByText('Units')).toBeInTheDocument()
    const call = vi.mocked(fetch).mock.calls.find(c => String(c[0]).includes('/api/admin/list-columns/values'))!
    expect(JSON.parse(String((call[1] as RequestInit).body))).toEqual({ list: 'returns', keys: ['units'], ids: ['q1'] })
  })
})
