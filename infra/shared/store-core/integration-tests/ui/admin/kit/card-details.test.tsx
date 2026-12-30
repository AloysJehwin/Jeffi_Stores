import type { ReactNode } from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import { ListColumnsProvider, useListColumnsState } from '@/components/admin/kit/own-columns'
import { DetailLines, useCardDetails, type CardDetail } from '@/components/admin/kit/card-details'

type Row = { id: string; name: string; city: string }
const DETAILS: CardDetail<Row>[] = [
  { key: 'name', label: 'Name', render: r => r.name },
  { key: 'city', label: 'City', render: r => r.city },
]
const rows: Row[] = [
  { id: 'a', name: 'Asha', city: 'Pune' },
  { id: 'b', name: 'Ravi', city: 'Agra' },
]
const id = (r: Row) => r.id

function Cards() {
  const details = useCardDetails({ list: 'returns', details: DETAILS, rows, id })
  return (
    <>
      {rows.map(r => (
        <article key={r.id} aria-label={r.id}>
          <DetailLines r={r} details={details} />
        </article>
      ))}
    </>
  )
}
function Offered() {
  const st = useListColumnsState()
  return <output>{(st?.standard.returns ?? []).map(c => c.key).join(',')}</output>
}
const withChoice = (columns: string[] | null, ui: ReactNode) => (
  <ListColumnsProvider initial={{ choices: columns ? { returns: columns } : {}, meta: { returns: [{ key: 'units', label: 'units', format: 'number', sortable: true }] } }}>{ui}</ListColumnsProvider>
)
const lines = (card: string) => within(screen.getByRole('article', { name: card })).getAllByText(/./).map(e => e.textContent)
const valueCalls = () => vi.mocked(fetch).mock.calls.filter(c => String(c[0]).includes('/api/admin/list-columns/values'))

describe('card details under the column menu', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ values: { a: { units: 3 }, b: { units: 1 } } }) })))
  })

  it("give a card its details in their order until the person chooses, and offer them to the list's menu", () => {
    render(
      withChoice(
        null,
        <>
          <Cards />
          <Offered />
        </>
      )
    )
    expect(lines('a')).toEqual(['Name', 'Asha', 'City', 'Pune'])
    expect(screen.getByRole('status')).toHaveTextContent('name,city')
    expect(valueCalls()).toHaveLength(0)
  })

  it("follow the person's choice: hidden, moved, and an added column read once for the cards on screen", async () => {
    render(withChoice(['city', '-name', '+units'], <Cards />))
    await waitFor(() => expect(lines('a')).toEqual(['City', 'Pune', 'Units', '3']))
    expect(lines('b')).toEqual(['City', 'Agra', 'Units', '1'])
    expect(valueCalls()).toHaveLength(1)
    expect(JSON.parse(String((valueCalls()[0][1] as RequestInit).body))).toEqual({ list: 'returns', keys: ['units'], ids: ['a', 'b'] })
  })

  it('keep the given details outside the admin layout', () => {
    render(<Cards />)
    expect(lines('b')).toEqual(['Name', 'Ravi', 'City', 'Agra'])
    expect(valueCalls()).toHaveLength(0)
  })
})
