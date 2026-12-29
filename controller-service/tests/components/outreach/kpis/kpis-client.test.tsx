import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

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
const nav = vi.hoisted(() => ({ replace: vi.fn() }))
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams('from=2026-12-01&to=2026-12-20'),
  useRouter: () => ({ replace: nav.replace, push: vi.fn() }),
  usePathname: () => '/workflows',
}))

import { callFunnel, callKpis, callTrend, flagCounts, groupKpis, outcomeMix, runKpis, type CallFact, type GroupRow } from '@controller/lib/outreach/kpis/formulas'
import KpisClient from '@controller/components/outreach/kpis/KpisClient'
import KpiFilters, { NO_FILTERS } from '@controller/components/outreach/kpis/KpiFilters'
import MetricInfo, { MetricKpi } from '@controller/components/outreach/kpis/MetricInfo'
import CallKpis from '@controller/components/outreach/kpis/CallKpis'
import CallCharts from '@controller/components/outreach/kpis/CallCharts'
import KpiTables from '@controller/components/outreach/kpis/KpiTables'
import ChannelKpis, { ChannelStat } from '@controller/components/outreach/kpis/ChannelKpis'
import RunKpis from '@controller/components/outreach/kpis/RunKpis'
import { oneDecimal, rupees } from '@controller/components/outreach/kpis/format'
import { siteKpis } from '@controller/lib/outreach/kpis/sites'

const fact = (o: Partial<CallFact> = {}): CallFact => ({
  day: '2026-12-10',
  direction: 'outbound',
  answered: true,
  durationS: 90,
  outcome: 'interested',
  agentTurns: 4,
  questions: 2,
  cutIn: false,
  aiMention: false,
  flags: { interest: 'interested', objection: 'price' },
  metrics: null,
  costPaise: 400,
  workflowId: 'w1',
  versionId: 'v1',
  agentRef: 'showcase-offer/2026-12-09.1',
  ...o,
})
const facts = [fact(), fact({ outcome: 'callback' }), fact({ answered: false, durationS: null, outcome: null }), fact({ outcome: 'not_interested', aiMention: true, durationS: 20 })]
const period = { from: '2026-12-01', to: '2026-12-20' }
const named = (rows: GroupRow[]) => rows.map(r => ({ ...r, workflowName: r.workflowId === 'w1' ? 'Showcase offer' : null, version: r.versionId === 'v1' ? 3 : null }))
const report = {
  period,
  previous: { from: '2026-11-11', to: '2026-11-30' },
  bucket: 'day',
  calls: callKpis(facts),
  previousCalls: callKpis(facts.slice(0, 2)),
  funnel: callFunnel(facts),
  mix: outcomeMix([...facts, fact({ outcome: 'booked_demo' })]),
  trend: callTrend(facts, period).rows,
  workflows: named(groupKpis(facts, 'workflow')),
  versions: named(groupKpis(facts, 'version')),
  agents: named(groupKpis(facts, 'agent')),
  flags: flagCounts(facts),
  tools: [{ tool: 'sendPreview', calls: 3, ok: 2, failed: 1, topError: 'Template rejected' }],
  channels: [
    {
      channel: 'whatsapp',
      metrics: [
        { id: 'sent', value: 40, prev: 20, base: null },
        { id: 'delivered', value: 36, prev: 20, base: 40 },
        { id: 'clicked', value: null, prev: null, base: null },
      ],
    },
    { channel: 'signups', metrics: [{ id: 'claimed', value: 2, prev: 0, base: null }] },
  ],
  runs: runKpis([{ started: 10, completed: 8, failed: 2, cancelled: 0, p50Ms: 4000, steps: 50, stepErrors: 3 }]),
  previousRuns: null,
  sites: siteKpis(
    { live: [{ toLiveMs: 7_200_000, aiPaise: 1200, rounds: 2 }, { toLiveMs: 21_600_000, aiPaise: 1800, rounds: 3 }], spendPaise: 3000, answered: 3, answeredLive: 2, wishes: 4, wishesDone: 3, wishesFailed: 1 },
    callKpis(facts).costPaise
  ),
  previousSites: siteKpis({ live: [{ toLiveMs: null, aiPaise: 900, rounds: 1 }], spendPaise: 900, answered: 2, answeredLive: 1, wishes: 1, wishesDone: 1, wishesFailed: 0 }, callKpis(facts.slice(0, 2)).costPaise),
  speed: { turns: 12, calls: 3, waitP50Ms: 820, waitP90Ms: 1400, soundP50Ms: 310 },
  previousSpeed: { turns: 6, calls: 2, waitP50Ms: 1000, waitP90Ms: 1800, soundP50Ms: 400 },
  tests: false,
  options: {
    workflows: [
      { id: 'w1', name: 'Showcase offer', archived: false },
      { id: 'w2', name: 'Old flow', archived: true },
    ],
    versions: [{ id: 'v1', version: 3, note: 'Shorter opening' }],
    programs: ['showcase'],
    agents: ['showcase-offer/2026-12-09.1'],
    owners: [{ id: 'a1', name: 'Asha' }],
  },
}

const urls: string[] = []
let fail = false
beforeEach(() => {
  urls.length = 0
  fail = false
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      urls.push(url)
      return (fail ? { ok: false, json: async () => ({ error: 'db down' }) } : { ok: true, json: async () => ({ kpis: report }) }) as Response
    })
  )
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('KpisClient', () => {
  it('shows the call KPIs, charts, tables, channels and runs for the period in the URL', async () => {
    render(<KpisClient />)
    expect(await screen.findByText('Template rejected')).toBeTruthy()
    expect(urls[0]).toContain('/api/admin/ecom/outreach/workflows/kpis?from=2026-12-01&to=2026-12-20')
    expect(screen.getAllByText('66.7%').length).toBeGreaterThan(0)
    expect(screen.getByText('Call funnel')).toBeTruthy()
    expect(screen.getByText('How answered calls ended')).toBeTruthy()
    expect(screen.getByText('booked demo')).toBeTruthy()
    expect(screen.getByText('By workflow')).toBeTruthy()
    expect(screen.getByText('Showcase offer · v3')).toBeTruthy()
    expect(screen.getAllByText('Not measured yet')).toHaveLength(5)
    expect(screen.getByText('WhatsApp')).toBeTruthy()
    expect(screen.getByText('Not recorded')).toBeTruthy()
    expect(screen.getByText('90.0%')).toBeTruthy()
    expect(screen.getByText('Run success rate')).toBeTruthy()
    expect(screen.getByText('80.0%')).toBeTruthy()
  })

  it('shows the sites the calls led to, what each cost, and how fast the agent answers', async () => {
    render(<KpisClient />)
    expect(await screen.findByText('Sites live')).toBeTruthy()
    expect(screen.getByText('₹23.00')).toBeTruthy()
    expect(screen.getByText('Sites ₹30.00 · calls ₹16.00')).toBeTruthy()
    expect(screen.getByText('2.5 builds per site')).toBeTruthy()
    expect(screen.getByText('2 of 3 answered')).toBeTruthy()
    expect(screen.getByText('9 in 10 within 5.6h')).toBeTruthy()
    expect(screen.getByText('3 of 4 · 1 failed')).toBeTruthy()
    expect(screen.getByText('820ms')).toBeTruthy()
    expect(screen.getByText('12 answers · 9 in 10 within 1.4s')).toBeTruthy()
    expect(screen.getByText('310ms')).toBeTruthy()
  })

  it('asks for test runs only with the switch, and says the daily run stats leave them out', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        urls.push(url)
        const kpis = url.includes('tests=1') ? { ...report, tests: true, runs: null, previousRuns: null } : report
        return { ok: true, json: async () => ({ kpis }) } as Response
      })
    )
    render(<KpisClient />)
    await screen.findByText('Template rejected')
    expect(urls[0]).not.toContain('tests=')
    fireEvent.click(screen.getByRole('switch', { name: 'Test runs only' }))
    await waitFor(() => expect(urls.some(u => u.includes('tests=1'))).toBe(true))
    expect(await screen.findByText(/leave test runs out/)).toBeTruthy()
  })

  it('reloads for a workflow, then one of its versions, and drops the per-workflow table', async () => {
    render(<KpisClient />)
    await screen.findByText('Template rejected')
    expect(screen.getByRole('option', { name: 'Old flow (archived)' })).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Workflow'), { target: { value: 'w1' } })
    await waitFor(() => expect(urls.some(u => u.includes('workflowId=w1'))).toBe(true))
    await waitFor(() => expect(screen.queryByText('By workflow')).toBeNull())
    fireEvent.change(screen.getByLabelText('Workflow version'), { target: { value: 'v1' } })
    await waitFor(() => expect(urls.some(u => u.includes('workflowId=w1') && u.includes('versionId=v1'))).toBe(true))
    fireEvent.change(screen.getByLabelText('Owner'), { target: { value: 'a1' } })
    await waitFor(() => expect(urls.some(u => u.includes('owner=a1'))).toBe(true))
  })

  it("on a workflow's page keeps the workflow fixed and names it", async () => {
    render(<KpisClient workflowId="w1" />)
    expect(await screen.findByText('Showcase offer')).toBeTruthy()
    expect(urls[0]).toContain('workflowId=w1')
    expect(screen.queryByLabelText('Workflow')).toBeNull()
    expect(screen.getByLabelText('Workflow version')).toBeTruthy()
  })

  it("on a workflow's page without calls shows its results and steps in its own cards, and no call numbers", async () => {
    const none = { previews: 0, previewOpens: null, claimed: 0, transferred: 0, paid: 0, costPaise: 0, costPerClaimPaise: null, costPerPaidPaise: null }
    const step = { nodeId: 't', type: 'trigger.list', label: 'Every morning', kind: 'other', runs: 4, ofFirst: 1, failRate: 0, failed: 0, held: 0, retries: 0, topError: null, waited: 0, stillWaiting: 0, waitP50Ms: null, waitP90Ms: null }
    const workflow = {
      profile: { calls: false, whatsapp: true, sms: false, email: false, showcase: true, waits: false },
      steps: { funnel: [step], failures: [], waits: [], asks: [{ nodeId: 'q', label: 'Ask for the logo', asked: 8, answered: 5, noAnswer: 2, stopped: 1, stillWaiting: 0, answerRate: 0.625, waitP50Ms: 1_800_000 }] },
      results: { ...none, previews: 3, claimed: 1 },
      previousResults: none,
    }
    const quiet = callKpis([])
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        urls.push(url)
        return { ok: true, json: async () => ({ kpis: { ...report, calls: quiet, previousCalls: quiet, workflow } }) } as Response
      })
    )
    const { container } = render(<KpisClient workflowId="w1" />)
    expect(await screen.findByText('Previews built')).toBeTruthy()
    expect(screen.getByText('Step funnel')).toBeTruthy()
    expect(screen.getByText('Every morning')).toBeTruthy()
    expect(screen.getByText('Asked on WhatsApp')).toBeTruthy()
    expect(screen.getByText('5 · 62.5%')).toBeTruthy()
    expect(screen.queryByText('Call funnel')).toBeNull()
    expect(screen.queryByText('By workflow')).toBeNull()
    expect(container.querySelector('[data-widget-area="console.workflows.w_w1.results"]')).toBeTruthy()
    expect(container.querySelector('[data-widget-area="console.workflows.w_w1.steps"]')).toBeTruthy()
    expect(container.querySelector('[data-widget-area="console.workflows.w_w1.sites"]')).toBeTruthy()
    expect(container.querySelector('[data-widget-area^="console.workflows.kpis."]')).toBeNull()
  })

  it('shows the error and keeps the filters', async () => {
    fail = true
    render(<KpisClient />)
    expect(await screen.findByText('db down')).toBeTruthy()
    expect(screen.getByLabelText('Program')).toBeTruthy()
  })
})

describe('KPI parts', () => {
  it('opens and closes the measured / improve popover', async () => {
    render(<MetricInfo label="Answer rate" measured="Answered of placed." improve="Call when they pick up." />)
    const button = screen.getByRole('button', { name: 'How Answer rate is measured' })
    expect(button.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(button)
    expect(await screen.findByText('Answered of placed.')).toBeTruthy()
    expect(screen.getByText('How to improve')).toBeTruthy()
    expect(button.getAttribute('aria-expanded')).toBe('true')
    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByText('Answered of placed.')).toBeNull())
  })

  it('labels a KPI tile from its metric id', () => {
    render(<MetricKpi id="answerRate" value="50.0%" delta={0.1} />)
    expect(screen.getByText('Answer rate')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'How Answer rate is measured' })).toBeTruthy()
  })

  it('shows a channel number with its share and change, or that it is not recorded', () => {
    render(
      <>
        <ChannelStat metric={{ id: 'delivered', value: 30, prev: 20, base: 40 }} />
        <ChannelStat metric={{ id: 'clicked', value: null, prev: null, base: null }} />
      </>
    )
    expect(screen.getByText('Delivered')).toBeTruthy()
    expect(screen.getByText('75.0%')).toBeTruthy()
    expect(screen.getByText('50%')).toBeTruthy()
    expect(screen.getByText('Not recorded')).toBeTruthy()
  })

  it('says why runs are missing when the filters split them', () => {
    render(<RunKpis runs={null} previous={null} />)
    expect(screen.getByText(/can't be split by version, program or agent/)).toBeTruthy()
  })

  it("says when the agent's answer times are not measured yet", () => {
    const none = { turns: 0, calls: 0, waitP50Ms: null, waitP90Ms: null, soundP50Ms: null }
    render(<CallKpis calls={report.calls} previous={report.previousCalls} speed={none} previousSpeed={none} />)
    expect(screen.getByText('Answer time')).toBeTruthy()
    expect(screen.getByText('First sound')).toBeTruthy()
    expect(screen.getAllByText('Not measured yet')).toHaveLength(7)
  })

  it('renders the call tiles, charts, tables and channels on their own', () => {
    render(
      <>
        <CallKpis calls={report.calls} previous={report.previousCalls} />
        <CallCharts report={{ ...report, bucket: 'day' }} />
        <KpiTables report={{ ...report, flags: [], tools: [] }} oneWorkflow />
        <ChannelKpis channels={report.channels as never} />
      </>
    )
    expect(screen.queryByText('By workflow')).toBeNull()
    expect(screen.getByText('No call flags recorded.')).toBeTruthy()
    expect(screen.getByText('No tool calls.')).toBeTruthy()
    expect(screen.getByText('Store sign-ups')).toBeTruthy()
  })

  it('clears the version when the workflow changes', () => {
    const onChange = vi.fn()
    render(<KpiFilters value={{ ...NO_FILTERS, workflowId: 'w1', versionId: 'v1' }} options={report.options} onChange={onChange} />)
    fireEvent.change(screen.getByLabelText('Workflow'), { target: { value: 'w2' } })
    expect(onChange).toHaveBeenCalledWith({ ...NO_FILTERS, workflowId: 'w2', versionId: '' })
  })

  it('formats money and one-decimal numbers', () => {
    expect([rupees(null), rupees(1250)]).toEqual(['-', '₹12.50'])
    expect([oneDecimal(null), oneDecimal(1.25)]).toEqual(['-', '1.3'])
  })
})
