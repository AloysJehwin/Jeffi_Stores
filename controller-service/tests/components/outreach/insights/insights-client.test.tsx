import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

vi.mock('@/components/admin/AdminSelect', () => ({
  default: ({ value, onChange, options, ...rest }: { value: string; onChange: (v: string) => void; options: { value: string; label: string }[] }) => (
    <select aria-label={(rest as { ariaLabel?: string }).ariaLabel} value={value} onChange={e => onChange(e.target.value)}>
      <option value="">-</option>
      {options.filter(o => o.value !== '').map(o => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  ),
}))

const urls: string[] = []
const series = Array.from({ length: 30 }, (_, i) => ({ day: `2026-11-${String(i + 1).padStart(2, '0')}`, started: i % 2 ? 10 : 0, completed: 8, failed: i % 2 ? 2 : 0, cancelled: 0, p50Ms: 1200, p95Ms: 4000, steps: 30 }))
const insights = {
  days: 30,
  workflowId: null,
  series,
  totals: { started: 150, completed: 120, failed: 30, cancelled: 0, steps: 450, failureRate: 0.2, p50Ms: 1200, p95Ms: 4000 },
  slowestNodes: [{ nodeId: 'send', nodeType: 'channel.whatsapp', count: 40, avgMs: 2500, p95Ms: 5000 }],
  errors: [{ nodeId: 'send', nodeType: 'channel.whatsapp', error: 'Template rejected', count: 12 }],
  health: { lagSeconds: 700, advancesPerMinute: 4.2, leaseLosses: 1, poisonRuns: 0, inbox: { pending: 3, unmatched: 1 } },
}

beforeEach(() => {
  urls.length = 0
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      urls.push(url)
      const body = url.includes('/insights') ? { insights } : { workflows: [{ id: 'w1', name: 'Win-back' }] }
      return { ok: true, json: async () => body } as Response
    }),
  )
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

import InsightsClient from '@controller/components/outreach/insights/InsightsClient'
import { fmtMs, pct } from '@controller/components/outreach/insights/InsightsCharts'

describe('InsightsCharts helpers', () => {
  it('formats durations and rates', () => {
    expect([fmtMs(null), fmtMs(450), fmtMs(2500), fmtMs(180_000)]).toEqual(['-', '450ms', '2.5s', '3m'])
    expect([pct(0), pct(0.054), pct(0.2)]).toEqual(['0%', '5.4%', '20%'])
  })
})

describe('InsightsClient', () => {
  it('shows the 30-day totals, errors, slowest nodes and the worker health', async () => {
    render(<InsightsClient />)
    expect(await screen.findByText('Template rejected')).toBeTruthy()
    expect(screen.getByText('20%')).toBeTruthy()
    expect(screen.getByText('Slowest nodes')).toBeTruthy()
    expect(screen.getByText('Worker health')).toBeTruthy()
    expect(screen.getByText('4.2')).toBeTruthy()
    expect(urls.some(u => u.includes('/insights?days=30'))).toBe(true)
  })

  it('reloads for one workflow and another range', async () => {
    render(<InsightsClient />)
    await screen.findByText('Template rejected')
    await waitFor(() => expect(screen.getByRole('option', { name: 'Win-back' })).toBeTruthy())
    fireEvent.change(screen.getByLabelText('Workflow'), { target: { value: 'w1' } })
    await waitFor(() => expect(urls.some(u => u.includes('workflowId=w1'))).toBe(true))
    fireEvent.change(screen.getByLabelText('Range'), { target: { value: '90' } })
    await waitFor(() => expect(urls.some(u => u.includes('days=90') && u.includes('workflowId=w1'))).toBe(true))
  })
})
