import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

vi.mock('@xyflow/react', () => ({
  ReactFlow: () => null, ReactFlowProvider: ({ children }: { children?: unknown }) => children, Background: () => null, Handle: () => null, Position: { Left: 'left', Right: 'right' },
  useReactFlow: () => ({ getZoom: () => 1 }),
}))
vi.mock('@xyflow/react/dist/style.css', () => ({}))

import StickyNoteNode, { newNote, renderNoteMarkdown } from '@controller/components/outreach/workflows/canvas/StickyNote'
import BuilderGroupNode from '@controller/components/outreach/workflows/canvas/BuilderGroup'
import ContextMenu from '@controller/components/outreach/workflows/canvas/ContextMenu'
import NodeSearch, { searchNodes } from '@controller/components/outreach/workflows/canvas/NodeSearch'
import ExecutionsSidebar from '@controller/components/outreach/workflows/canvas/ExecutionsSidebar'
import RunOverlay from '@controller/components/outreach/workflows/canvas/RunOverlay'
import { paletteEntries } from '@controller/components/outreach/workflows/graph-utils'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const note = { id: 'note_1', text: 'Hello **there**\n- one\n- two', color: 'blue', position: { x: 0, y: 0 }, size: { width: 260, height: 180 } }

describe('BuilderGroup', () => {
  const group = { id: 'builder', label: 'AI call', nodes: ['call', 'stt', 'agent', 'tts'] }

  it('names the block, counts its nodes, renames on double click and ungroups', () => {
    const onRename = vi.fn()
    const onUngroup = vi.fn()
    render(<BuilderGroupNode {...({ id: 'group:builder', data: { group, onRename, onUngroup }, selected: false } as any)} />)
    expect(screen.getByText('AI call')).toBeTruthy()
    expect(screen.getByText('4 nodes')).toBeTruthy()
    fireEvent.doubleClick(screen.getByText('AI call'))
    const input = screen.getByLabelText('Block name')
    fireEvent.change(input, { target: { value: 'Ask call' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onRename).toHaveBeenCalledWith('builder', 'Ask call')
    fireEvent.click(screen.getByLabelText('Ungroup'))
    expect(onUngroup).toHaveBeenCalledWith('builder')
  })

  it('drags by the header only, and offers collapse and delete', () => {
    const onToggle = vi.fn()
    const onDelete = vi.fn()
    render(<BuilderGroupNode {...({ id: 'group:builder', data: { group, onToggle, onDelete }, selected: false } as any)} />)
    expect(screen.getByTestId('wf-group-builder').firstElementChild!.className).toContain('wf-builder-handle')
    expect(screen.getByLabelText('Collapse').getAttribute('aria-expanded')).toBe('true')
    fireEvent.click(screen.getByLabelText('Collapse'))
    expect(onToggle).toHaveBeenCalledWith('builder')
    fireEvent.click(screen.getByLabelText('Delete block'))
    expect(onDelete).toHaveBeenCalledWith('builder')
  })

  it('shows its status and errors on the header', () => {
    render(<BuilderGroupNode {...({ id: 'group:builder', data: { group, status: 'failed', errors: 2 }, selected: false } as any)} />)
    expect(screen.getByText('Failed')).toBeTruthy()
    expect(screen.getByTitle('2 nodes have errors')).toBeTruthy()
  })

  it('collapsed: one card with the count and overall status, and it expands again', () => {
    const onToggle = vi.fn()
    render(<BuilderGroupNode {...({ id: 'group:builder', data: { group, collapsed: true, status: 'done', onToggle }, selected: false } as any)} />)
    const card = screen.getByTestId('wf-group-builder')
    expect(card.getAttribute('data-collapsed')).toBe('true')
    expect(screen.getByText('AI call')).toBeTruthy()
    expect(screen.getByText('4 nodes')).toBeTruthy()
    expect(screen.getByText('Done')).toBeTruthy()
    expect(screen.queryByLabelText('Ungroup')).toBeNull()
    fireEvent.click(screen.getByLabelText('Expand'))
    expect(onToggle).toHaveBeenCalledWith('builder')
  })

  it('hides collapse and delete from a read only view without handlers', () => {
    render(<BuilderGroupNode {...({ id: 'group:builder', data: { group, readOnly: true }, selected: false } as any)} />)
    expect(screen.queryByLabelText('Collapse')).toBeNull()
    expect(screen.queryByLabelText('Delete block')).toBeNull()
  })

  it('is read only without write access', () => {
    render(<BuilderGroupNode {...({ id: 'group:builder', data: { group: { id: 'b', nodes: ['x'] }, readOnly: true }, selected: true } as any)} />)
    expect(screen.getByText('Block')).toBeTruthy()
    expect(screen.queryByLabelText('Ungroup')).toBeNull()
    fireEvent.doubleClick(screen.getByText('Block'))
    expect(screen.queryByLabelText('Block name')).toBeNull()
  })
})

describe('StickyNote', () => {
  it('draws markdown when idle, never raw HTML', () => {
    const { container } = render(<StickyNoteNode {...({ id: 'note:note_1', data: { note: { ...note, text: '<b>x</b> **bold** [site](https://example.com)' } }, selected: false } as any)} />)
    expect(container.querySelector('b')).toBeNull()
    expect(container.querySelector('strong')?.textContent).toBe('bold')
    expect(container.querySelector('a')?.getAttribute('href')).toBe('https://example.com')
    expect(screen.getByText(/<b>x<\/b>/)).toBeTruthy()
  })

  it('renders lists and headings', () => {
    const { container } = render(<div>{renderNoteMarkdown('# Title\n- a\n- b')}</div>)
    expect(container.querySelectorAll('li')).toHaveLength(2)
    expect(container.textContent).toContain('Title')
  })

  it('shows colour, size and delete when selected and reports edits', () => {
    const onChange = vi.fn()
    const onRemove = vi.fn()
    render(<StickyNoteNode {...({ id: 'note:note_1', data: { note, onChange, onRemove }, selected: true } as any)} />)
    fireEvent.click(screen.getByLabelText('Colour pink'))
    expect(onChange).toHaveBeenCalledWith('note_1', { color: 'pink' })
    fireEvent.click(screen.getByLabelText('Size L'))
    expect(onChange).toHaveBeenCalledWith('note_1', { size: { width: 380, height: 280 } })
    fireEvent.click(screen.getByLabelText('Delete note'))
    expect(onRemove).toHaveBeenCalledWith('note_1')
  })

  it('edits the text on double click and is read only without write access', () => {
    const onChange = vi.fn()
    const { rerender } = render(<StickyNoteNode {...({ id: 'n', data: { note, onChange }, selected: false } as any)} />)
    fireEvent.doubleClick(screen.getByTestId('wf-note-note_1'))
    fireEvent.change(screen.getByLabelText('Note text'), { target: { value: 'new' } })
    expect(onChange).toHaveBeenCalledWith('note_1', { text: 'new' })
    rerender(<StickyNoteNode {...({ id: 'n', data: { note, readOnly: true }, selected: true } as any)} />)
    expect(screen.queryByLabelText('Note text')).toBeNull()
    expect(screen.queryByLabelText('Delete note')).toBeNull()
  })

  it('makes a note with the first free id', () => {
    expect(newNote(['note_1', 'note_2'], { x: 1.4, y: 2.6 })).toMatchObject({ id: 'note_3', position: { x: 1, y: 3 } })
  })
})

describe('NodeSearch', () => {
  it('lists matches under the field and picks with a click or Enter', () => {
    const onPick = vi.fn()
    render(<NodeSearch onPick={onPick} onClose={() => {}} />)
    const input = screen.getByLabelText('Add a node')
    fireEvent.change(input, { target: { value: 'wait' } })
    const options = screen.getAllByRole('option')
    expect(options.length).toBeGreaterThan(0)
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onPick).toHaveBeenCalledTimes(1)
    fireEvent.click(options[0].querySelector('button')!)
    expect(onPick).toHaveBeenCalledTimes(2)
  })

  it('closes on Escape and says when nothing matches', () => {
    const onClose = vi.fn()
    render(<NodeSearch where="Insert on this connection" onPick={() => {}} onClose={onClose} />)
    const input = screen.getByLabelText('Insert on this connection')
    fireEvent.change(input, { target: { value: 'zzzzzzzz' } })
    expect(screen.getByText('No node matches.')).toBeTruthy()
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(onClose).toHaveBeenCalled()
  })

  it('can leave triggers out', () => {
    const all = paletteEntries()
    expect(searchNodes(all, 'trigger').some(e => e.type.startsWith('trigger.'))).toBe(true)
    expect(searchNodes(all, 'trigger', t => t.startsWith('trigger.')).some(e => e.type.startsWith('trigger.'))).toBe(false)
  })
})

describe('ExecutionsSidebar', () => {
  it('lists the recent runs and picks one, picking it again clears it', async () => {
    const runs = [
      { id: 'r1', status: 'completed', started_at: '2026-12-04T10:00:00Z', contact: { id: 'c1', name: 'Asha', phone: '+91******10' } },
      { id: 'r2', status: 'failed', started_at: '2026-12-04T09:00:00Z', subject: { type: 'contact', id: 'c2', label: 'Ravi' } },
    ]
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ runs }), text: async () => JSON.stringify({ runs }) })))
    const onSelect = vi.fn()
    const { rerender } = render(<ExecutionsSidebar workflowId="w1" selectedRunId={null} onSelect={onSelect} onClose={() => {}} />)
    fireEvent.click(await screen.findByText('Asha'))
    expect(onSelect).toHaveBeenCalledWith('r1')
    expect(screen.getByText('Ravi')).toBeTruthy()
    rerender(<ExecutionsSidebar workflowId="w1" selectedRunId="r1" onSelect={onSelect} onClose={() => {}} />)
    fireEvent.click(screen.getByText('Asha'))
    expect(onSelect).toHaveBeenLastCalledWith(null)
  })

  it('shows an empty state', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ runs: [] }), text: async () => '{"runs":[]}' })))
    render(<ExecutionsSidebar workflowId="w1" selectedRunId={null} onSelect={() => {}} onClose={() => {}} />)
    await waitFor(() => expect(screen.getByText('No runs yet.')).toBeTruthy())
  })
})

describe('RunOverlay', () => {
  const detail = { run: { id: 'r1', status: 'completed', started_at: '2026-12-04T10:00:00Z' }, steps: [{ id: 's1', node_id: 'a' }], workflow: { version: 3 } } as any

  it('asks before pinning the run outputs on the draft, then reports what it did', () => {
    const onDebug = vi.fn(() => ({ pinned: 2, skipped: 1 }))
    render(<RunOverlay detail={detail} error={null} showCounts countsReady onToggleCounts={() => {}} onDebug={onDebug} onClose={() => {}} canWrite />)
    fireEvent.click(screen.getByText('Debug in editor'))
    expect(onDebug).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText('Pin'))
    expect(onDebug).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('status').textContent).toBe('2 pinned, 1 too large')
  })

  it('names a published version "v3" and a test run of the draft "draft test 16", never "v-16"', () => {
    const { unmount } = render(<RunOverlay detail={detail} error={null} showCounts countsReady onToggleCounts={() => {}} onDebug={() => ({ pinned: 0, skipped: 0 })} onClose={() => {}} canWrite />)
    expect(screen.getByTestId('run-overlay').textContent).toMatch(/· v3/)
    unmount()
    render(<RunOverlay detail={{ ...detail, workflow: { version: -16 } }} error={null} showCounts countsReady onToggleCounts={() => {}} onDebug={() => ({ pinned: 0, skipped: 0 })} onClose={() => {}} canWrite />)
    const text = screen.getByTestId('run-overlay').textContent!
    expect(text).toMatch(/· draft test 16/)
    expect(text).not.toMatch(/v-16/)
  })

  it('offers no debug without write access, toggles the counts and closes', () => {
    const onToggle = vi.fn()
    const onClose = vi.fn()
    render(<RunOverlay detail={detail} error={null} showCounts={false} countsReady={false} onToggleCounts={onToggle} onDebug={() => ({ pinned: 0, skipped: 0 })} onClose={onClose} canWrite={false} />)
    expect(screen.queryByText('Debug in editor')).toBeNull()
    fireEvent.click(screen.getByRole('switch', { name: /Runs per connection/ }))
    expect(onToggle).toHaveBeenCalledWith(true)
    fireEvent.click(screen.getByLabelText('Close run overlay'))
    expect(onClose).toHaveBeenCalled()
  })

  it('shows a load error', () => {
    render(<RunOverlay detail={null} error="Could not load the run" showCounts={false} countsReady={false} onToggleCounts={() => {}} onDebug={() => ({ pinned: 0, skipped: 0 })} onClose={() => {}} canWrite />)
    expect(screen.getByText('Could not load the run')).toBeTruthy()
  })
})

describe('ContextMenu', () => {
  it('lists its actions, runs one and closes', () => {
    const onClose = vi.fn()
    const onSelect = vi.fn()
    render(<ContextMenu x={10} y={10} label="Canvas actions" onClose={onClose} items={[{ id: 'group', label: 'Group', onSelect }, { id: 'gone', label: 'Remove', danger: true, disabled: true, onSelect: vi.fn() }]} />)
    expect(screen.getByRole('menu', { name: 'Canvas actions' })).toBeTruthy()
    expect((screen.getByRole('menuitem', { name: 'Remove' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByRole('menuitem', { name: 'Group' }))
    expect(onSelect).toHaveBeenCalled()
    expect(onClose).toHaveBeenCalled()
  })

  it('closes on Escape and on a click outside, and shows nothing without items', () => {
    const onClose = vi.fn()
    const { unmount } = render(<ContextMenu x={0} y={0} label="m" onClose={onClose} items={[{ id: 'a', label: 'A', onSelect: vi.fn() }]} />)
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
    fireEvent.pointerDown(document.body)
    expect(onClose).toHaveBeenCalledTimes(2)
    unmount()
    render(<ContextMenu x={0} y={0} label="m" onClose={onClose} items={[]} />)
    expect(screen.queryByRole('menu')).toBeNull()
  })
})
