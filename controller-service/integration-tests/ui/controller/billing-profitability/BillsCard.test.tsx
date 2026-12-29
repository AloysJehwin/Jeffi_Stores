import { describe, it, expect, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => true }))
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => vi.fn() }))

import { BillsCard, SourceTile } from '@controller/app/(controller)/controller/billing/_components/profitability/BillsCard'
import { BILL_GAPS } from '@controller/lib/overviews/profitability'
import { STORE_A, billSources, manualBills, period, storeOptions } from './fixtures'

const [aws, azure, twilio, razorpay] = billSources
const card = (over: Partial<Parameters<typeof BillsCard>[0]> = {}) => render(<BillsCard sources={billSources} bills={manualBills} period={period} stores={storeOptions} tenant="" {...over} />)
const rowOf = (text: string) => within(screen.getByText(text).closest('tr') as HTMLElement)

describe('SourceTile', () => {
  it('shows a synced source as Connected with its last sync and notes', () => {
    render(<ul><SourceTile s={aws} /></ul>)
    expect(screen.getByText('AWS')).toBeInTheDocument()
    expect(screen.getByText('Cost Explorer: servers, databases, storage')).toBeInTheDocument()
    expect(screen.getByText('Connected')).toBeInTheDocument()
    expect(screen.getByText(/Synced .*: 42 rows, ₹18,500 for 2026-11-01 to 2026-11-06/)).toBeInTheDocument()
    expect(screen.getByText('Reads Cost Explorer with the platform role.')).toBeInTheDocument()
    expect(screen.queryByText('Needs:')).toBeNull()
  })

  it('shows a failed sync with its error', () => {
    render(<ul><SourceTile s={azure} /></ul>)
    expect(screen.getByText('Last sync failed')).toBeInTheDocument()
    expect(screen.getByText(/: Cost Management returned 429/)).toBeInTheDocument()
    expect(screen.queryByText('Connected')).toBeNull()
    expect(screen.queryByText(/Synced /)).toBeNull()
  })

  it('shows a pod-identity source on this machine as Production only, hiding a stale local error', () => {
    render(<ul><SourceTile s={{ ...azure, podOnly: true }} /></ul>)
    expect(screen.getByText('Production only')).toBeInTheDocument()
    expect(screen.getByText("Signs in with the controller pod's identity, so it syncs in production, not on this machine.")).toBeInTheDocument()
    expect(screen.queryByText('Last sync failed')).toBeNull()
    expect(screen.queryByText(/Cost Management returned 429/)).toBeNull()
  })

  it('shows a configured source that never synced as Set up, not synced', () => {
    render(<ul><SourceTile s={razorpay} /></ul>)
    expect(screen.getByText('Set up, not synced')).toBeInTheDocument()
    expect(screen.queryByText(/Synced /)).toBeNull()
  })

  it('shows a source that is not set up with the settings it needs and the steps', () => {
    render(<ul><SourceTile s={twilio} /></ul>)
    expect(screen.getByText('Not set up')).toBeInTheDocument()
    expect(screen.getByText('Needs:')).toBeInTheDocument()
    expect(screen.getByText('TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN')).toBeInTheDocument()
    for (const step of twilio.setup) expect(screen.getByText(step)).toBeInTheDocument()
    expect(screen.queryByText(/Synced /)).toBeNull()
  })

  it('leaves out the Needs line when nothing is missing', () => {
    render(<ul><SourceTile s={{ ...twilio, missing: [] }} /></ul>)
    expect(screen.getByText('Not set up')).toBeInTheDocument()
    expect(screen.queryByText('Needs:')).toBeNull()
  })

  it('leaves out the notes line when a configured source has none', () => {
    render(<ul><SourceTile s={{ ...aws, notes: [] }} /></ul>)
    expect(screen.queryByText('Reads Cost Explorer with the platform role.')).toBeNull()
  })
})

describe('BillsCard', () => {
  it('shows a tile per source with its status', () => {
    card()
    expect(screen.getByText('Bills')).toBeInTheDocument()
    expect(screen.getByText('real bills, synced daily or entered by hand')).toBeInTheDocument()
    for (const s of billSources) expect(screen.getByText(s.label)).toBeInTheDocument()
    for (const t of ['Connected', 'Last sync failed', 'Not set up', 'Set up, not synced']) expect(screen.getByText(t)).toBeInTheDocument()
  })

  it('has the Sync now and Record a bill actions', () => {
    card()
    expect(screen.getByRole('button', { name: /Sync now/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Record a bill/ })).toBeInTheDocument()
  })

  it('lists the hand-entered bills with provider, service line, category, period and store', () => {
    card()
    expect(screen.getByText('Entered by hand')).toBeInTheDocument()
    for (const h of ['Provider', 'For', 'Period', 'Store', 'Amount', 'By']) expect(screen.getByRole('columnheader', { name: h })).toBeInTheDocument()
    const inr = rowOf('Sarvam')
    expect(inr.getByText('Speech API · #INV-77 · November invoice')).toBeInTheDocument()
    expect(inr.getByText('AI providers')).toBeInTheDocument()
    expect(inr.getByText('2026-11-01 to 2026-11-07')).toBeInTheDocument()
    expect(inr.getByText('Whole platform')).toBeInTheDocument()
    expect(inr.getByText('admin@jeffistores.in')).toBeInTheDocument()
  })

  it('shows a one-day bill as a single date, a store name, and no author as a dash', () => {
    card()
    const usd = rowOf('Google')
    expect(usd.getByText('Gemini API')).toBeInTheDocument()
    expect(usd.getByText('2026-11-03')).toBeInTheDocument()
    expect(usd.queryByText(/ to /)).toBeNull()
    expect(usd.getByText('Halo Audio')).toBeInTheDocument()
    expect(usd.getByText('–')).toBeInTheDocument()
  })

  it('shows the rupee amount, and the original amount under a foreign-currency bill only', () => {
    card()
    const inr = rowOf('Sarvam')
    expect(inr.getByText('₹2,500')).toBeInTheDocument()
    expect(inr.queryByText(/INR /)).toBeNull()
    const usd = rowOf('Google')
    expect(usd.getByText('₹1,050')).toBeInTheDocument()
    expect(usd.getByText('USD 12.5')).toBeInTheDocument()
  })

  it('gives each bill a delete button named after it', () => {
    card()
    expect(screen.getByRole('button', { name: 'Delete Sarvam 2026-11-01' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Delete Google 2026-11-03' })).toBeInTheDocument()
  })

  it('falls back to the raw category and to a removed store', () => {
    const odd = { ...manualBills[0], id: 'odd', category: 'weird', tenant_id: '99999999-9999-4999-8999-999999999999' }
    card({ bills: [odd] })
    const row = rowOf('Sarvam')
    expect(row.getByText('weird')).toBeInTheDocument()
    expect(row.getByText('a removed store')).toBeInTheDocument()
  })

  it('names a credits bill Credit, not its raw category', () => {
    const credit = { ...manualBills[0], id: 'credit', category: 'credits', amount: -500, amount_inr: -500 }
    card({ bills: [credit] })
    const row = rowOf('Sarvam')
    expect(row.getByText('Credit')).toBeInTheDocument()
    expect(row.queryByText('credits')).toBeNull()
  })

  it('shows the empty state without hand-entered bills', () => {
    card({ bills: [] })
    expect(screen.getByText('No bill entered by hand overlaps this period.')).toBeInTheDocument()
    expect(screen.queryByRole('table')).toBeNull()
  })

  it('narrows to the selected store, with the shared-bills hint and the store heading', () => {
    card({ tenant: STORE_A })
    expect(screen.getByText('shared bills are not split per store')).toBeInTheDocument()
    expect(screen.queryByText('real bills, synced daily or entered by hand')).toBeNull()
    expect(screen.getByText('Entered by hand for this store')).toBeInTheDocument()
    expect(screen.getByText('Google')).toBeInTheDocument()
    expect(screen.queryByText('Sarvam')).toBeNull()
  })

  it('shows the empty state when the selected store has no bills', () => {
    card({ tenant: '22222222-2222-4222-8222-222222222222' })
    expect(screen.getByText('No bill entered by hand overlaps this period.')).toBeInTheDocument()
  })

  it('lists what still is not pulled', () => {
    card()
    expect(screen.getByText('Still not pulled')).toBeInTheDocument()
    expect(BILL_GAPS.length).toBeGreaterThan(0)
    for (const g of BILL_GAPS) {
      expect(screen.getByText(g.title)).toBeInTheDocument()
      expect(screen.getByText(g.body)).toBeInTheDocument()
      expect(screen.getByText(g.needs)).toBeInTheDocument()
    }
  })
})
