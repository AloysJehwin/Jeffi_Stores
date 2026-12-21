import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { asMember } from '../../_support'
import { control, json } from './_fixtures'

const showToast = vi.fn<(...a: any[]) => any>()
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }), useToastOptional: () => ({ showToast }) }))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/components/ui/DateTimePicker', () => ({ default: ({ value, onChange }: any) => <input type="datetime-local" aria-label="Started" value={value} onChange={e => onChange(e.target.value)} /> }))

import ActivityTabs from '@admin/app/(admin)/admin/tasks/_components/issue/ActivityTabs'
import CommentsTab from '@admin/app/(admin)/admin/tasks/_components/issue/CommentsTab'
import HistoryTab from '@admin/app/(admin)/admin/tasks/_components/issue/HistoryTab'
import WorklogTab from '@admin/app/(admin)/admin/tasks/_components/issue/WorklogTab'

const comment = (id: string, authorId: string, body: string) => ({ id, author: { id: authorId, name: authorId === 'u1' ? 'Asha' : 'Ravi' }, body, mentions: [], editedAt: null, createdAt: '2026-06-01T10:00:00Z', attachments: [] })
const entry = (id: string, over: Record<string, unknown>) => ({ id, taskId: 'i1', issueKey: 'OPS-1', issueTitle: 'x', actor: { id: 'u2', name: 'Ravi' }, kind: 'field', field: null, oldValue: null, newValue: null, meta: {}, createdAt: '2026-06-01T10:00:00Z', ...over })
const fetchMock = vi.fn()
const calls = (part: string, method = 'GET') => fetchMock.mock.calls.filter(([u, i]) => String(u).includes(part) && (i?.method ?? 'GET') === method)

beforeEach(() => {
  showToast.mockReset()
  fetchMock.mockReset()
  fetchMock.mockImplementation(async (url: string, init?: any) => {
    const u = String(url)
    if (u.endsWith('/comments') && init?.method === 'POST') return json(true, { comment: comment('c3', 'u1', JSON.parse(init.body).body) })
    if (u.endsWith('/comments')) return json(true, { comments: [comment('c1', 'u2', 'Boxes arrived'), comment('c2', 'u1', 'Packing now')] })
    if (u.startsWith('/api/admin/tasks/comments/')) return json(true, {})
    if (u.endsWith('/activity'))
      return json(true, { activity: [entry('a1', { kind: 'created' }), entry('a2', { field: 'priority', oldValue: 'low', newValue: 'high' })] })
    if (u.endsWith('/worklogs') && init?.method === 'POST') return json(true, { worklog: { id: 'w2', admin: { id: 'u1', name: 'Asha' }, minutes: 90, startedAt: '2026-06-02T10:00:00Z', note: null, createdAt: '2026-06-02T10:00:00Z' } })
    if (u.endsWith('/worklogs')) return json(true, { worklogs: [{ id: 'w1', admin: { id: 'u2', name: 'Ravi' }, minutes: 120, startedAt: '2026-06-01T10:00:00Z', note: 'Labels', createdAt: '2026-06-01T10:00:00Z' }] })
    return json(true, {})
  })
  vi.stubGlobal('fetch', fetchMock)
})

describe('ActivityTabs', () => {
  it('switches between comments, history and the work log', async () => {
    render(asMember(<ActivityTabs ctl={control({ issue: { ...control().issue, commentCount: 2 } }) as any} />, ['tasks:write']))
    expect(await screen.findByText('Boxes arrived')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Comments (2)' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'History' }))
    expect(await screen.findByText('Created the issue')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Work log' }))
    expect(await screen.findByText('Ravi logged 2h')).toBeInTheDocument()
  })
})

describe('CommentsTab', () => {
  it('adds a comment and counts it; only the author may edit or delete', async () => {
    const ctl = control()
    render(asMember(<CommentsTab ctl={ctl as any} />, ['tasks:write']))
    await screen.findByText('Packing now')
    expect(screen.getAllByRole('button', { name: 'Edit comment' })).toHaveLength(1)
    fireEvent.change(screen.getByRole('combobox', { name: 'Add a comment' }), { target: { value: 'Shipped', selectionStart: 7 } })
    fireEvent.click(screen.getByRole('button', { name: 'Comment' }))
    expect(await screen.findByText('Shipped')).toBeInTheDocument()
    expect(JSON.parse(calls('/comments', 'POST')[0][1].body)).toEqual({ body: 'Shipped', mentions: [] })
    expect(ctl.update).toHaveBeenCalled()
    fireEvent.click(screen.getAllByRole('button', { name: 'Delete comment' })[0])
    const dialog = screen.getByRole('dialog', { name: 'Delete this comment?' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(calls('/api/admin/tasks/comments/c2', 'DELETE')).toHaveLength(1))
    expect(screen.queryByText('Packing now')).not.toBeInTheDocument()
  })

  it('hides the box from readers', async () => {
    render(asMember(<CommentsTab ctl={control({ canWrite: false }) as any} />, ['tasks:read']))
    await screen.findByText('Packing now')
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit comment' })).not.toBeInTheDocument()
  })
})

describe('HistoryTab', () => {
  it('lists changes newest first with from and to', async () => {
    render(asMember(<HistoryTab ctl={control() as any} />, ['tasks:write']))
    const first = await screen.findByText('Changed priority')
    const items = screen.getAllByRole('listitem')
    expect(items[0]).toContainElement(first)
    expect(items[0]).toHaveTextContent('Low')
    expect(items[0]).toHaveTextContent('High')
    expect(items[1]).toHaveTextContent('Created the issue')
  })
})

describe('WorklogTab', () => {
  it('logs time as minutes and reloads the issue', async () => {
    const ctl = control()
    render(asMember(<WorklogTab ctl={ctl as any} />, ['tasks:write']))
    await screen.findByText('Ravi logged 2h')
    expect(screen.queryByRole('button', { name: 'Delete this entry' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Log time' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Time spent' }), { target: { value: 'x' } })
    expect(screen.getByText('Write the time like 1d 2h 30m.')).toBeInTheDocument()
    fireEvent.change(screen.getByRole('textbox', { name: 'Time spent' }), { target: { value: '1h 30m' } })
    fireEvent.click(screen.getAllByRole('button', { name: 'Log time' }).at(-1)!)
    await waitFor(() => expect(ctl.reload).toHaveBeenCalled())
    expect(JSON.parse(calls('/worklogs', 'POST')[0][1].body)).toMatchObject({ minutes: 90 })
    expect(screen.getByText('Asha logged 1h 30m')).toBeInTheDocument()
  })
})
