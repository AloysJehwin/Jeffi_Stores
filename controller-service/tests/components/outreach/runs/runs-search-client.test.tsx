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

const calls: string[] = []
const mk = (i: number, extra: object = {}) => ({
  id: `r${i}`, workflow_id: 'w1', workflow_name: 'Intro', version_id: 'v1', status: 'completed', started_at: `2026-12-02T10:${String(59 - i).padStart(2, '0')}:00Z`, finished_at: `2026-12-02T10:${String(59 - i).padStart(2, '0')}:30Z`,
  outcome: 'done', error: null, source: 'list', steps: 3, is_test: false, contact: { id: 'c1', name: `Acme ${i}`, phone: '••••3210' }, ...extra,
})

beforeEach(() => {
  calls.length = 0
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push(url)
      const body = url.includes('/runs?')
        ? { runs: url.includes('before=') ? [mk(60)] : Array.from({ length: 50 }, (_, i) => mk(i)) }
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
  it('loads runs with a link to each run, and refetches when the status filter changes', async () => {
    render(<RunsSearchClient />)
    expect(await screen.findByText('Acme 0 · ••••3210')).toBeTruthy()
    expect(screen.getAllByRole('link', { name: 'Open run' })[0].getAttribute('href')).toBe('/workflows/runs/r0')
    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'failed' } })
    await waitFor(() => expect(calls.some(c => c.includes('/runs?') && c.includes('status=failed'))).toBe(true))
  })

  it('loads more from the started_at of the last row', async () => {
    render(<RunsSearchClient />)
    fireEvent.click(await screen.findByRole('button', { name: 'Load more' }))
    await waitFor(() => expect(calls.some(c => c.includes('before=2026-12-02T10%3A10%3A00Z'))).toBe(true))
    expect(await screen.findByText('Acme 60 · ••••3210')).toBeTruthy()
  })
})
