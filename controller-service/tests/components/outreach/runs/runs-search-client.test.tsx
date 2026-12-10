import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

// The filter bar keeps its filters in the URL; a test sets them here.
const url = vi.hoisted(() => ({ search: '' }))
const push = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/workflows',
  useSearchParams: () => new URLSearchParams(url.search),
}))
const bar = vi.hoisted(() => ({ props: null as any }))
vi.mock('@/components/admin/kit/list-filters', () => ({
  ListFilters: (props: any) => {
    bar.props = props
    return null
  },
}))

const calls: string[] = []
const mk = (i: number, extra: object = {}) => ({
  id: `r${i}`, workflow_id: 'w1', workflow_name: 'Intro', version_id: 'v1', status: 'completed', started_at: `2026-12-02T10:${String(59 - i).padStart(2, '0')}:00Z`, finished_at: `2026-12-02T10:${String(59 - i).padStart(2, '0')}:30Z`,
  outcome: 'done', error: null, source: 'list', steps: 3, is_test: false, contact: { id: 'c1', name: `Acme ${i}`, phone: '••••3210' }, ...extra,
})

beforeEach(() => {
  calls.length = 0
  url.search = 'tab=runs'
  bar.props = null
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push(url)
      const body = url.includes('/runs?')
        ? { runs: url.includes('before=') ? [mk(60)] : Array.from({ length: 50 }, (_, i) => mk(i)) }
        : url.includes('/runs/top-failures')
          ? { since: '2026-12-01T10:00:00Z', groups: [] }
          : { workflows: [{ id: 'w1', name: 'Intro', scope: 'outreach', archived_at: null }] }
      return { ok: true, json: async () => body } as Response
    }),
  )
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

import RunsSearchClient from '@controller/components/outreach/runs/RunsSearchClient'

describe('RunsSearchClient', () => {
  it('loads runs with a link to each run, filtered by the status in the URL', async () => {
    url.search = 'tab=runs&status=failed'
    render(<RunsSearchClient />)
    expect(await screen.findByText('Acme 0 · ••••3210')).toBeTruthy()
    expect(screen.getAllByRole('link', { name: 'Open run' })[0].getAttribute('href')).toBe('/workflows/runs/r0')
    expect(calls.some(c => c.includes('/runs?') && c.includes('status=failed'))).toBe(true)
  })

  it('gives the shared filter bar the run fields, with workflow, status and source as quick filters', async () => {
    render(<RunsSearchClient />)
    await screen.findByText('Acme 0 · ••••3210')
    await waitFor(() => expect(bar.props.fields[0].options).toEqual([{ value: 'w1', label: 'Intro' }]))
    expect(bar.props).toMatchObject({ tab: 'runs', views: false, search: { param: 'q' } })
    expect(bar.props.fields.filter((f: any) => f.quick).map((f: any) => f.name)).toEqual(['workflowId', 'status', 'source'])
    expect(bar.props.fields.map((f: any) => f.label)).toEqual(['Workflow', 'Status', 'Source', 'Started', 'Test', 'Dry', 'Tag', 'Node reached', 'Run data'])
  })

  it('sends tag, node, meta key=value, dry and the started days from the URL, and shows the top failures panel', async () => {
    url.search = 'tab=runs&tag=refund&node=wa&meta=order%3DA-1&dry=1&from=2026-12-01&to=2026-12-02&executionId=11111111-2222-3333-4444-555555555555'
    render(<RunsSearchClient />)
    await screen.findByText('Acme 0 · ••••3210')
    const c = calls.find(x => x.includes('/runs?'))!
    for (const part of ['tag=refund', 'node=wa', 'meta.order=A-1', 'dry=1', 'from=', 'to=', 'executionId=11111111-2222-3333-4444-555555555555']) expect(c).toContain(part)
    fireEvent.click(screen.getByRole('button', { name: 'clear' }))
    expect(push.mock.calls[0][0]).not.toContain('executionId')
    fireEvent.click(screen.getByRole('button', { name: 'Top failures' }))
    await waitFor(() => expect(calls.some(x => x.includes('/runs/top-failures?period=24h'))).toBe(true))
  })

  it('shows Dry and tag badges and a column per saved meta key', async () => {
    vi.mocked(fetch).mockImplementation(async (url: any) => {
      calls.push(String(url))
      const body = String(url).includes('/runs?') ? { runs: [mk(0, { is_dry: true, annotation: { tags: ['vip'], by: 'a', at: 'x' }, meta: { order: 'A-9' } })] } : { workflows: [] }
      return { ok: true, json: async () => body } as Response
    })
    render(<RunsSearchClient />)
    expect(await screen.findByText('Dry')).toBeTruthy()
    expect(screen.getByText('vip')).toBeTruthy()
    expect(screen.getByRole('columnheader', { name: 'order' })).toBeTruthy()
    expect(screen.getByText('A-9')).toBeTruthy()
  })

  it('loads more from the started_at of the last row', async () => {
    render(<RunsSearchClient />)
    fireEvent.click(await screen.findByRole('button', { name: 'Load more' }))
    await waitFor(() => expect(calls.some(c => c.includes('before=2026-12-02T10%3A10%3A00Z'))).toBe(true))
    expect(await screen.findByText('Acme 60 · ••••3210')).toBeTruthy()
  })
})
