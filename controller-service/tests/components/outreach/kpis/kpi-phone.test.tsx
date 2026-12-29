import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'

vi.mock('@/components/admin/AdminSelect', () => ({
  default: ({ value, onChange, options, ...rest }: { value: string; onChange: (v: string) => void; options: { value: string; label: string }[] }) => (
    <select aria-label={(rest as { ariaLabel?: string }).ariaLabel} value={value} onChange={e => onChange(e.target.value)}>
      {options.map(o => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  ),
}))

import KpiFilters, { activeFilters, KpiFilterButton, NO_FILTERS, type KpiFilterValues } from '@controller/components/outreach/kpis/KpiFilters'
import PhoneCards from '@controller/components/outreach/kpis/PhoneCards'
import SiteKpis from '@controller/components/outreach/kpis/SiteKpis'
import { StepAsks, StepFailures, StepWaits } from '@controller/components/outreach/kpis/StepKpis'
import { GroupTable, ToolsCard } from '@controller/components/outreach/kpis/KpiTables'
import { groupKpis, type CallFact } from '@controller/lib/outreach/kpis/formulas'
import { siteKpis } from '@controller/lib/outreach/kpis/sites'
import type { StepRow } from '@controller/lib/outreach/kpis/workflow'

const options = {
  workflows: [{ id: 'w1', name: 'Showcase offer', archived: false }],
  versions: [{ id: 'v1', version: 3, note: null }],
  programs: ['showcase'],
  agents: ['showcase-offer/2026-12-09.1'],
  owners: [{ id: 'a1', name: 'Asha' }],
}

const realMatch = window.matchMedia
beforeEach(() => {
  window.matchMedia = ((q: string) => ({ matches: q.includes('max-width'), media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
})
afterEach(() => {
  cleanup()
  window.matchMedia = realMatch
})

function PhoneFilters({ initial, onChange, fixed }: { initial: KpiFilterValues; onChange: (v: KpiFilterValues) => void; fixed?: boolean }) {
  const [value, setValue] = useState(initial)
  const [sheet, setSheet] = useState(false)
  const change = (v: KpiFilterValues) => {
    onChange(v)
    setValue(v)
  }
  return (
    <>
      <KpiFilterButton count={activeFilters(value, fixed)} onClick={() => setSheet(true)} />
      <KpiFilters value={value} options={options} onChange={change} fixedWorkflow={fixed} sheet={sheet} onCloseSheet={() => setSheet(false)} />
    </>
  )
}

describe('KPI filters on a phone', () => {
  it('opens one Filters button as a sheet from below, applies several choices together, then counts and lists them', () => {
    const onChange = vi.fn()
    render(<PhoneFilters initial={NO_FILTERS} onChange={onChange} />)
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }))
    const sheet = screen.getByRole('dialog')
    fireEvent.change(within(sheet).getByLabelText('Program'), { target: { value: 'showcase' } })
    fireEvent.change(within(sheet).getByLabelText('Owner'), { target: { value: 'a1' } })
    fireEvent.click(within(sheet).getByRole('switch', { name: 'Test runs only' }))
    expect(onChange).not.toHaveBeenCalled()
    fireEvent.click(within(sheet).getByRole('button', { name: 'Show results' }))
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenCalledWith({ ...NO_FILTERS, program: 'showcase', owner: 'a1', tests: '1' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('button', { name: 'Filters (3)' })).toBeTruthy()
    expect(screen.getByText('Program: showcase')).toBeTruthy()
    expect(screen.getByText('Owner: Asha')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Remove Program filter' }))
    expect(onChange).toHaveBeenLastCalledWith({ ...NO_FILTERS, owner: 'a1', tests: '1' })
    fireEvent.click(screen.getByRole('button', { name: 'Remove Test runs only filter' }))
    expect(onChange).toHaveBeenLastCalledWith({ ...NO_FILTERS, owner: 'a1' })
    expect(screen.getByRole('button', { name: 'Filters (1)' })).toBeTruthy()
  })

  it("keeps a workflow page's own workflow: not counted, not listed, and kept by Clear all; an unchanged sheet reloads nothing", () => {
    const onChange = vi.fn()
    render(<PhoneFilters initial={{ ...NO_FILTERS, workflowId: 'w1', versionId: 'v1', owner: 'a1' }} onChange={onChange} fixed />)
    expect(screen.queryByRole('button', { name: 'Remove Workflow filter' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Filters (2)' }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Show results' }))
    expect(onChange).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Filters (2)' }))
    const sheet = screen.getByRole('dialog')
    expect(within(sheet).queryByLabelText('Workflow')).toBeNull()
    fireEvent.click(within(sheet).getByRole('button', { name: 'Clear all' }))
    fireEvent.click(within(sheet).getByRole('button', { name: 'Show results' }))
    expect(onChange).toHaveBeenCalledWith({ ...NO_FILTERS, workflowId: 'w1' })
    expect(screen.getByRole('button', { name: 'Filters' })).toBeTruthy()
  })
})

const step = (i: number): StepRow => ({
  nodeId: `n${i}`,
  type: 'whatsapp.send',
  label: `Step ${i}`,
  kind: 'other',
  runs: 10,
  ofFirst: 1,
  failRate: 0.1,
  failed: 1,
  held: 0,
  retries: 2,
  topError: 'Template rejected',
  waited: 4,
  stillWaiting: 1,
  waitP50Ms: 60_000,
  waitP90Ms: 120_000,
})
const cards = (root: HTMLElement) => root.querySelectorAll('[data-list-card]').length

describe('KPI tables on a phone', () => {
  it('shows step failures as cards with the facts that decide, ten at a time', () => {
    const { container } = render(<StepFailures rows={Array.from({ length: 12 }, (_, i) => step(i + 1))} />)
    expect(container.querySelector('table')).toBeNull()
    expect(cards(container)).toBe(10)
    expect(screen.queryByText('Retries')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }))
    expect(cards(container)).toBe(2)
    expect(screen.getByText('Step 12')).toBeTruthy()
  })

  it('shows waits and WhatsApp questions as cards', () => {
    const ask = { nodeId: 'q', label: 'Ask for the logo', asked: 8, answered: 5, noAnswer: 2, stopped: 1, stillWaiting: 0, answerRate: 0.625, waitP50Ms: 1_800_000 }
    const { container } = render(
      <>
        <StepWaits rows={[step(1)]} />
        <StepAsks rows={[ask]} />
      </>
    )
    expect(container.querySelector('table')).toBeNull()
    expect(cards(container)).toBe(2)
    expect(screen.getByText('1m')).toBeTruthy()
    expect(screen.getByText('5 · 62.5%')).toBeTruthy()
    expect(screen.queryByText('Stopped')).toBeNull()
  })

  it('shows the per-workflow and tool tables as cards', () => {
    const fact: CallFact = {
      day: '2026-12-10',
      direction: 'outbound',
      answered: true,
      durationS: 90,
      outcome: 'interested',
      agentTurns: 4,
      questions: 2,
      cutIn: false,
      aiMention: false,
      flags: {},
      metrics: null,
      costPaise: 400,
      workflowId: 'w1',
      versionId: 'v1',
      agentRef: 'showcase-offer/2026-12-09.1',
    }
    const rows = groupKpis([fact], 'workflow').map(r => ({ ...r, workflowName: 'Showcase offer', version: 3 }))
    const { container } = render(
      <>
        <GroupTable title="By workflow" rows={rows} name={r => r.workflowName ?? '-'} />
        <ToolsCard tools={[{ tool: 'sendPreview', calls: 3, ok: 2, failed: 1, topError: 'Template rejected' }]} />
      </>
    )
    expect(container.querySelector('table')).toBeNull()
    expect(cards(container)).toBe(2)
    expect(screen.getByText('Showcase offer')).toBeTruthy()
    expect(screen.getByText('Next step')).toBeTruthy()
    expect(screen.queryByText('Questions')).toBeNull()
    expect(screen.getByText('Template rejected')).toBeTruthy()
  })

  it('pages any rows it is given, a card each', () => {
    const rows = Array.from({ length: 11 }, (_, i) => ({ id: `r${i}`, n: i }))
    const { container } = render(<PhoneCards rows={rows} rowKey={r => r.id} cols={[{ key: 'id', label: '', render: r => r.id }, { key: 'n', label: 'Number', render: r => String(r.n) }]} />)
    expect(cards(container)).toBe(10)
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }))
    expect(cards(container)).toBe(1)
  })
})

describe('Site KPIs', () => {
  it('shows a period without live sites as no cost rather than a free one', () => {
    const none = siteKpis({ live: [], spendPaise: 0, answered: 4, answeredLive: 0, wishes: 0, wishesDone: 0, wishesFailed: 0 }, 1600)
    render(<SiteKpis sites={none} previous={none} />)
    expect(screen.getByText('Sites live')).toBeTruthy()
    expect(screen.getByText('Cost per live site')).toBeTruthy()
    expect(screen.getByText('0 of 4 answered')).toBeTruthy()
    expect(screen.getByText('Sites ₹0.00 · calls ₹16.00')).toBeTruthy()
    expect(screen.getAllByText('-').length).toBeGreaterThan(1)
  })
})
