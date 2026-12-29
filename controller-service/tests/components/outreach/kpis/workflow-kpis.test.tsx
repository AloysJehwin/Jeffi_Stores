import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, renderHook, screen } from '@testing-library/react'
import { isAreaKey } from '@/lib/dashboards/layout'
import { kpiAreas, TAB_AREAS } from '@controller/components/outreach/kpis/areas'
import { useWaitTime } from '@controller/components/outreach/kpis/format'
import ResultKpis from '@controller/components/outreach/kpis/ResultKpis'
import StepKpis from '@controller/components/outreach/kpis/StepKpis'
import type { ResultKpis as Results, StepRow } from '@controller/lib/outreach/kpis/workflow'

beforeEach(() => vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, json: async () => ({}) }) as Response)))
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const area = kpiAreas('6F1C2D3E-0000-4000-8000-00000000ABCD')
const profile = { calls: true, whatsapp: true, sms: false, email: false, showcase: true, waits: true }
const results = (o: Partial<Results> = {}): Results => ({
  previews: 10,
  previewOpens: 5,
  claimed: 4,
  transferred: 1,
  paid: 2,
  costPaise: 10_000,
  costPerClaimPaise: 2500,
  costPerPaidPaise: 5000,
  ...o,
})
const NOTHING = results({ previews: 0, previewOpens: null, claimed: 0, transferred: 0, paid: 0, costPaise: 0, costPerClaimPaise: null, costPerPaidPaise: null })
const row = (o: Partial<StepRow> & Pick<StepRow, 'nodeId' | 'label'>): StepRow => ({
  type: 'call.place',
  runs: 0,
  failed: 0,
  held: 0,
  retries: 0,
  topError: null,
  waited: 0,
  stillWaiting: 0,
  waitP50Ms: null,
  waitP90Ms: null,
  kind: 'other',
  ofFirst: null,
  failRate: null,
  ...o,
})

describe('card areas', () => {
  it("names each workflow's own areas, and the tab keeps its old ones", () => {
    expect(area('results')).toBe('console.workflows.w_6f1c2d3e_0000_4000_8000_00000000abcd.results')
    expect(TAB_AREAS('calls')).toBe('console.workflows.kpis.calls')
    expect([area('flags_tools'), area('by_version'), TAB_AREAS('steps')].every(isAreaKey)).toBe(true)
  })
})

describe('ResultKpis', () => {
  it('shows previews, opens, claims, payments and the cost of a paying customer', () => {
    const { container } = render(<ResultKpis kpis={{ profile, results: results(), previousResults: results({ claimed: 2, paid: 1 }) }} area={area} />)
    for (const label of ['Results', 'Previews built', 'Previews opened', 'Claimed', 'Paid', 'Cost per paid customer']) expect(screen.getByText(label)).toBeTruthy()
    expect(screen.getByText('50.0% of previews')).toBeTruthy()
    expect(screen.getByText('1 moved to a store')).toBeTruthy()
    expect(screen.getByText('50.0% of claimed')).toBeTruthy()
    expect(screen.getByText('₹50.00')).toBeTruthy()
    expect(screen.getByText('₹100.00 spent · ₹25.00 per claim')).toBeTruthy()
    expect(container.querySelector(`[data-widget-area="${area('results')}"]`)).toBeTruthy()
  })

  it('says when preview opens are not recorded yet', () => {
    render(<ResultKpis kpis={{ profile, results: results({ previewOpens: null }), previousResults: NOTHING }} area={area} />)
    expect(screen.getByText('Not recorded yet')).toBeTruthy()
  })

  it('leaves out previews for a workflow without Showcase steps, and says only calls and site AI record a cost', () => {
    const noCalls = { ...profile, calls: false, showcase: false }
    render(<ResultKpis kpis={{ profile: noCalls, results: NOTHING, previousResults: NOTHING }} area={area} />)
    expect(screen.queryByText('Previews built')).toBeNull()
    expect(screen.getByText('Claimed')).toBeTruthy()
    expect(screen.getByText('Only calls and site AI record a cost')).toBeTruthy()
  })
})

describe('StepKpis', () => {
  const steps = {
    funnel: [row({ nodeId: 't', label: 'Every morning', type: 'trigger.list', runs: 10, ofFirst: 1 }), row({ nodeId: 'c', label: 'Call the shop', runs: 6, ofFirst: 0.6 })],
    failures: [row({ nodeId: 'c', label: 'Call the shop', runs: 6, failed: 2, held: 1, retries: 3, topError: 'No answer', failRate: 1 / 3 })],
    waits: [row({ nodeId: 'r', label: 'Wait for a yes', type: 'wait.reply', waited: 4, stillWaiting: 1, waitP50Ms: 90 * 60_000, waitP90Ms: 3 * 86_400_000 })],
    asks: [],
  }

  it('shows the funnel, the failures with their error, and the waits', () => {
    const { container } = render(<StepKpis steps={steps} area={area} />)
    for (const label of ['Its steps', 'Step funnel', 'Failures per step', 'Waiting times', 'Waiting now', 'Most common error']) expect(screen.getByText(label)).toBeTruthy()
    expect(screen.getByText('10 · 100.0%')).toBeTruthy()
    expect(screen.getByText('6 · 60.0%')).toBeTruthy()
    expect(screen.getByText('No answer')).toBeTruthy()
    expect(screen.getByText('33.3%')).toBeTruthy()
    expect(screen.getByText('1.5h')).toBeTruthy()
    expect(screen.getByText('3.0d')).toBeTruthy()
    expect(container.querySelector(`[data-widget-area="${area('steps')}"]`)).toBeTruthy()
  })

  it('says when no run came and no step failed, and has no waits card without wait steps', () => {
    render(<StepKpis steps={{ funnel: [row({ nodeId: 't', label: 'Every morning' })], failures: [], waits: [], asks: [] }} area={area} />)
    expect(screen.getByText('No runs in this period.')).toBeTruthy()
    expect(screen.getByText('No step failed in this period.')).toBeTruthy()
    expect(screen.queryByText('Waiting times')).toBeNull()
    expect(screen.queryByText('Asked on WhatsApp')).toBeNull()
  })

  it('shows each WhatsApp question by how runs left it, and says when the steps are test runs', () => {
    const ask = { nodeId: 'q', label: 'Ask for the logo', asked: 8, answered: 5, noAnswer: 2, stopped: 1, stillWaiting: 3, answerRate: 0.625, waitP50Ms: 30 * 60_000 }
    render(<StepKpis steps={{ ...steps, asks: [ask] }} tests area={area} />)
    expect(screen.getByText('Asked on WhatsApp')).toBeTruthy()
    for (const label of ['Question', 'Asked', 'Answered', 'Stopped', 'Median wait', 'Ask for the logo']) expect(screen.getByText(label)).toBeTruthy()
    expect(screen.getByText('5 · 62.5%')).toBeTruthy()
    expect(screen.getByText('30m')).toBeTruthy()
    expect(screen.getByText(/test runs started in the period/)).toBeTruthy()
  })

  it('explains why there are no step numbers when the filters split them', () => {
    render(<StepKpis steps={null} area={area} />)
    expect(screen.getByText(/can't be split by program or agent/)).toBeTruthy()
    expect(screen.queryByText('Step funnel')).toBeNull()
  })
})

describe('useWaitTime', () => {
  it('goes from seconds to minutes, hours and days', () => {
    const { result } = renderHook(() => useWaitTime())
    expect([null, 45_000, 12 * 60_000, 3.5 * 3_600_000, 50 * 3_600_000].map(result.current)).toEqual(['-', '45.0s', '12m', '3.5h', '2.1d'])
  })
})
