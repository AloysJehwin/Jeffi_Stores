import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'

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

import VersionsPanel from '@controller/components/outreach/workflows/VersionsPanel'

afterEach(cleanup)

const node = (id: string, label?: string) => ({ id, type: 'delay', label, config: { minutes: 5 }, position: { x: 0, y: 0 } })
const version = (id: string, v: number, nodes: ReturnType<typeof node>[]) => ({
  id, workflow_id: 'w1', version: v, graph: { nodes, edges: [] }, validation: { ok: true, errors: [], warnings: [] }, created_by: 'ann', created_at: '2026-12-01T10:00:00Z',
})

describe('VersionsPanel', () => {
  const versions = [version('v1', 1, [node('a')]), version('v2', 2, [node('a')])]

  it('lists versions, marks the published one and diffs it against the draft', () => {
    render(<VersionsPanel workflowId="w1" versions={versions} currentVersionId="v2" draft={{ nodes: [node('a'), node('b', 'Nudge')], edges: [] }} onRestored={() => {}} onClose={() => {}} />)
    expect(screen.getByText('Published')).toBeTruthy()
    const diff = screen.getByTestId('version-diff')
    expect(within(diff).getByText('1 added')).toBeTruthy()
    expect(within(diff).getByText('+ Nudge')).toBeTruthy()
  })

  it('shows the note given when a version was published', () => {
    const noted = [{ ...versions[0], note: 'Softer opening line' }, versions[1]]
    render(<VersionsPanel workflowId="w1" versions={noted} currentVersionId="v2" draft={versions[1].graph} onRestored={() => {}} onClose={() => {}} />)
    expect(screen.getByTestId('version-note-1').textContent).toBe('Softer opening line')
    expect(screen.queryByTestId('version-note-2')).toBeNull()
  })

  it('restores only after the second click, then reloads', async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({}) }))
    vi.stubGlobal('fetch', fetchMock)
    const onRestored = vi.fn()
    render(<VersionsPanel workflowId="w1" versions={versions} currentVersionId="v2" draft={versions[1].graph} onRestored={onRestored} onClose={() => {}} />)
    fireEvent.click(screen.getAllByRole('button', { name: 'Restore to draft' })[1])
    expect(fetchMock).not.toHaveBeenCalled()
    expect(screen.getByText('Replaces the draft; publish to make it live')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Confirm restore' }))
    await waitFor(() => expect(onRestored).toHaveBeenCalled())
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('/api/admin/ecom/outreach/workflows/w1/versions/v1/restore')
    expect(init.method).toBe('POST')
  })
})
