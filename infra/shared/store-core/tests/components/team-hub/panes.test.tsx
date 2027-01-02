import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup, within } from '@testing-library/react'
vi.mock('@/components/admin/kit/toast', async orig => ({ ...(await orig<any>()), useActionToast: () => (globalThis as any).__toast }))
vi.mock('@/components/ui/DatePicker', () => ({ default: ({ value, onChange, 'aria-label': label }: any) => <input aria-label={label} value={value} onChange={e => onChange(e.target.value)} /> }))
import { toastStub, fakeEvents, stubFetch } from './_setup'
beforeEach(() => {
  ;(globalThis as any).__toast = toastStub
  vi.clearAllMocks()
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

import ForwardPane from '@/components/team-hub/ForwardPane'
import InfoTabs from '@/components/team-hub/InfoTabs'
import SearchPane, { Marked } from '@/components/team-hub/SearchPane'
import TaskPane from '@/components/team-hub/TaskPane'
import TasksList from '@/components/team-hub/TasksList'
import { RecordCardsProvider } from '@/components/team-hub/RecordCards'
import { TeamFeaturesContext, ALL_FEATURES } from '@/components/team-hub/hooks'

const msg = (over: any = {}) => ({ id: 'm1', channelId: 'c1', authorId: 'a2', authorName: 'Asha Rao', body: 'Please check the stock count\nsecond line', threadRootId: null, attachments: [], reactions: {}, editedAt: null, deletedAt: null, createdAt: '2026-12-12T10:00:00Z', records: [], ...over })
const channels = [
  { id: 'c1', kind: 'dm' as const, name: 'Asha Rao', unread: 0, lastMessage: null, members: [{ adminId: 'me', name: 'Me' }, { adminId: 'a2', name: 'Asha Rao' }] },
  { id: 'c2', kind: 'group' as const, name: 'Ops', unread: 0, lastMessage: null, members: [] },
]
const people = [
  { adminId: 'me', name: 'Me', email: 'me@x.co', role: 'admin', online: true, lastSeenAt: null },
  { adminId: 'a2', name: 'Asha Rao', email: 'asha@x.co', role: 'admin', online: true, lastSeenAt: null },
  { adminId: 'a3', name: 'Dev Kumar', email: 'dev@x.co', role: 'admin', online: false, lastSeenAt: null },
]

describe('ForwardPane', () => {
  it('lists chats then people without a chat, and posts the chosen targets with the note', async () => {
    const calls = stubFetch([['POST /api/t/messages/m1/forward', { channelIds: ['c2', 'x9'] }, 201]])
    const onDone = vi.fn()
    render(<ForwardPane apiBase="/api/t" message={msg()} channels={channels} people={people} me="me" onBack={() => {}} onClose={() => {}} onDone={onDone} />)
    expect(screen.getByRole('checkbox', { name: 'Ops' })).toBeTruthy()
    expect(screen.getByRole('checkbox', { name: 'Dev Kumar' })).toBeTruthy()
    expect(screen.getAllByRole('checkbox', { name: 'Asha Rao' })).toHaveLength(1)
    expect((screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByRole('checkbox', { name: 'Ops' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Dev Kumar' }))
    fireEvent.change(screen.getByLabelText('Add a note (optional)'), { target: { value: ' fyi ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send to 2' }))
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(['c2', 'x9']))
    expect(calls.at(-1)!.body).toEqual({ channelIds: ['c2'], adminIds: ['a3'], note: 'fyi' })
  })

  it('filters by search and stops at ten targets', () => {
    stubFetch([])
    const many = Array.from({ length: 12 }, (_, i) => ({ ...channels[1], id: `g${i}`, name: `Group ${i}` }))
    render(<ForwardPane apiBase="/api/t" message={msg()} channels={many} people={[]} me="me" onBack={() => {}} onClose={() => {}} onDone={() => {}} />)
    for (let i = 0; i < 10; i++) fireEvent.click(screen.getByRole('checkbox', { name: `Group ${i}` }))
    expect((screen.getByRole('checkbox', { name: 'Group 10' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Search chats and people'), { target: { value: 'group 11' } })
    expect(screen.queryByRole('checkbox', { name: 'Group 1' })).toBeNull()
  })

  it('shows the server error and stays open', async () => {
    stubFetch([['POST', { error: 'Not a member' }, 403]])
    const onDone = vi.fn()
    render(<ForwardPane apiBase="/api/t" message={msg()} channels={channels} people={[]} me="me" onBack={() => {}} onClose={() => {}} onDone={onDone} />)
    fireEvent.click(screen.getByRole('checkbox', { name: 'Ops' }))
    fireEvent.click(screen.getByRole('button', { name: 'Send to 1' }))
    await waitFor(() => expect(toastStub.error).toHaveBeenCalledWith('Not a member'))
    expect(onDone).not.toHaveBeenCalled()
  })
})

describe('TaskPane', () => {
  const members = [{ adminId: 'me', name: 'Me' }, { adminId: 'a2', name: 'Asha Rao' }]
  const R = '11111111-1111-4111-8111-111111111111'

  it('prefills the title from the message and posts the task', async () => {
    const calls = stubFetch([['POST /api/t/tasks', { task: { id: 't1' } }, 201]])
    const onCreated = vi.fn()
    render(<RecordCardsProvider apiBase="/api/t"><TaskPane apiBase="/api/t" channelId="c1" message={msg()} members={members} me="me" onBack={() => {}} onClose={() => {}} onCreated={onCreated} /></RecordCardsProvider>)
    expect((screen.getByLabelText(/Title/) as HTMLInputElement).value).toBe('Please check the stock count')
    fireEvent.click(screen.getByRole('combobox', { name: 'Assign to' }))
    fireEvent.click(screen.getByRole('option', { name: 'Asha Rao' }))
    fireEvent.change(screen.getByLabelText('Due date'), { target: { value: '2026-12-20' } })
    fireEvent.change(screen.getByLabelText('Notes'), { target: { value: 'before Friday' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create task' }))
    await waitFor(() => expect(onCreated).toHaveBeenCalled())
    expect(calls.at(-1)!.body).toEqual({ channelId: 'c1', messageId: 'm1', title: 'Please check the stock count', assigneeId: 'a2', dueAt: new Date('2026-12-20T23:59:00+05:30').toISOString(), notes: 'before Friday' })
  })

  it('shows and sends the linked record, and needs a title', async () => {
    stubFetch([['POST /api/t/records/resolve', { cards: [{ kind: 'order', id: R, access: 'ok', title: 'Order #1042' }] }], ['POST /api/t/tasks', { task: {} }, 201]])
    render(<RecordCardsProvider apiBase="/api/t"><TaskPane apiBase="/api/t" channelId="c1" message={msg({ records: [{ kind: 'order', id: R }] })} members={members} me="me" onBack={() => {}} onClose={() => {}} onCreated={() => {}} /></RecordCardsProvider>)
    expect(await screen.findByText('Order #1042')).toBeTruthy()
    fireEvent.change(screen.getByLabelText(/Title/), { target: { value: '' } })
    expect((screen.getByRole('button', { name: 'Create task' }) as HTMLButtonElement).disabled).toBe(true)
  })
})

describe('SearchPane', () => {
  const results = [{ message: msg({ id: 'm9', body: 'the stock count is done', attachments: [{ name: 'stock.xlsx' }] }), channelId: 'c2', channelName: 'Ops' }]

  it('searches this chat first, jumps to a result, and can widen to all chats and files', async () => {
    const calls = stubFetch([['GET /api/t/search', { results }]])
    const onJump = vi.fn()
    render(<SearchPane apiBase="/api/t" channelId="c1" onJump={onJump} onBack={() => {}} onClose={() => {}} />)
    fireEvent.change(screen.getByLabelText('Search'), { target: { value: 'stock' } })
    const row = await screen.findByRole('button', { name: /stock count is done/ })
    expect(calls.at(-1)!.url).toBe('/api/t/search?q=stock&type=messages&channel=c1')
    fireEvent.click(row)
    expect(onJump).toHaveBeenCalledWith('c2', 'm9')
    fireEvent.click(screen.getByRole('button', { name: 'All chats' }))
    await waitFor(() => expect(calls.at(-1)!.url).toBe('/api/t/search?q=stock&type=messages'))
    fireEvent.click(screen.getByRole('button', { name: 'Files' }))
    await waitFor(() => expect(calls.at(-1)!.url).toBe('/api/t/search?q=stock&type=files'))
    expect(await screen.findByText((_, el) => el?.tagName === 'SPAN' && el.textContent === 'stock.xlsx')).toBeTruthy()
  })

  it('waits for two letters', () => {
    const calls = stubFetch([])
    render(<SearchPane apiBase="/api/t" channelId="c1" onJump={() => {}} onBack={() => {}} onClose={() => {}} />)
    fireEvent.change(screen.getByLabelText('Search'), { target: { value: 's' } })
    expect(screen.getByText('Keep typing')).toBeTruthy()
    expect(calls).toHaveLength(0)
  })

  it('marks the match', () => {
    const { container } = render(<Marked text="Stock count" q="stock" />)
    expect(container.querySelector('mark')!.textContent).toBe('Stock')
  })
})

describe('InfoTabs', () => {
  const att = (n: string, kind = 'image', type = 'image/png') => ({ key: n, url: `/${n}`, name: n, type, size: 1, kind })
  const routes = (): [string, unknown][] => [
    ['GET /api/t/channels/c1/media?type=media', { items: [{ messageId: 'm1', createdAt: '2026-12-12T10:00:00Z', authorName: 'Asha', attachment: att('a.png') }] }],
    ['GET /api/t/channels/c1/media?type=files', { items: [{ messageId: 'm2', createdAt: '2026-12-12T10:00:00Z', authorName: 'Asha', attachment: att('b.pdf', 'file', 'application/pdf') }] }],
    ['GET /api/t/channels/c1/media?type=records', { items: [{ messageId: 'm3', createdAt: '2026-12-12T10:00:00Z', authorName: 'Asha', ref: { kind: 'order', id: 'o1' } }] }],
    ['POST /api/t/records/resolve', { cards: [{ kind: 'order', id: 'o1', access: 'ok', title: 'Order #7' }] }],
    ['GET /api/t/channels/c1/pins', { messages: [msg({ id: 'm4', body: 'Pinned note', pinnedAt: 'x' })] }],
    ['GET /api/t/tasks', { tasks: [] }],
  ]
  const mount = (features = ALL_FEATURES, onJump = vi.fn()) => ({ onJump, ...render(<TeamFeaturesContext.Provider value={features}><RecordCardsProvider apiBase="/api/t"><InfoTabs apiBase="/api/t" events={fakeEvents().events} channelId="c1" onJump={onJump} /></RecordCardsProvider></TeamFeaturesContext.Provider>) })

  it('shows media as thumbnails that open the viewer', async () => {
    stubFetch(routes())
    mount()
    fireEvent.click(await screen.findByRole('button', { name: 'Open a.png' }))
    expect(screen.getByRole('dialog', { name: 'Media viewer' })).toBeTruthy()
  })

  it('switches to files, records, pinned and tasks', async () => {
    stubFetch(routes())
    const { onJump } = mount()
    fireEvent.click(screen.getByRole('button', { name: 'Files' }))
    expect(await screen.findByRole('link', { name: 'Open b.pdf' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Records' }))
    expect(await screen.findByText('Order #7')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Pinned' }))
    fireEvent.click(await screen.findByRole('button', { name: /Pinned note/ }))
    expect(onJump).toHaveBeenCalledWith('c1', 'm4')
    fireEvent.click(screen.getByRole('button', { name: 'Tasks' }))
    expect(await screen.findByText('No open tasks. Make one from a message.')).toBeTruthy()
  })

  it('reloads pins on a pin frame', async () => {
    const calls = stubFetch(routes())
    const ev = fakeEvents()
    render(<TeamFeaturesContext.Provider value={ALL_FEATURES}><InfoTabs apiBase="/api/t" events={ev.events} channelId="c1" /></TeamFeaturesContext.Provider>)
    fireEvent.click(screen.getByRole('button', { name: 'Pinned' }))
    await screen.findByText('Pinned note')
    const n = calls.filter(c => c.url.endsWith('/pins')).length
    ev.emit({ type: 'pin', channelId: 'c1', messageId: 'm4', pinnedAt: null, pinnedBy: null })
    await waitFor(() => expect(calls.filter(c => c.url.endsWith('/pins')).length).toBe(n + 1))
  })

  it('shows only the tabs the host turned on, and nothing when none', () => {
    stubFetch(routes())
    const { container, unmount } = mount({ ...ALL_FEATURES, media: false, tasks: false })
    expect(screen.queryByRole('button', { name: 'Media' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Records' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Pinned' })).toBeTruthy()
    unmount()
    const none = mount({ records: false, tasks: false, pins: false, forward: false, search: false, media: false, moderate: false })
    expect(none.container.firstChild).toBeNull()
    expect(container).toBeTruthy()
  })
})

describe('TasksList', () => {
  const task = (over: any = {}) => ({ id: 't1', channelId: 'c1', messageId: 'm1', title: 'Count the bolts', notes: null, assigneeId: 'a2', assigneeName: 'Asha Rao', createdBy: 'me', createdByName: 'Me', dueAt: '2020-01-01T00:00:00Z', status: 'open', record: null, completedAt: null, createdAt: '2026-12-12T10:00:00Z', ...over })

  it('lists open tasks with assignee and due date, and ticks one off', async () => {
    const calls = stubFetch([['GET /api/t/tasks?channel=c1&status=open', { tasks: [task()] }], ['PATCH /api/t/tasks/t1', { task: task({ status: 'done' }) }]])
    render(<TasksList apiBase="/api/t" events={fakeEvents().events} channelId="c1" />)
    expect(await screen.findByText('Count the bolts')).toBeTruthy()
    expect(screen.getByText('Asha Rao')).toBeTruthy()
    expect(screen.getByText(/^Due /)).toBeTruthy()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Mark Count the bolts done' }))
    await waitFor(() => expect(calls.find(c => c.method === 'PATCH')!.body).toEqual({ status: 'done' }))
    expect(screen.queryByText('Count the bolts')).toBeNull()
  })

  it('filters to done tasks and reloads on a task frame', async () => {
    const calls = stubFetch([['GET /api/t/tasks?channel=c1&status=open', { tasks: [] }], ['GET /api/t/tasks?channel=c1&status=done', { tasks: [task({ status: 'done' })] }]])
    const ev = fakeEvents()
    render(<TasksList apiBase="/api/t" events={ev.events} channelId="c1" />)
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    const row = await screen.findByText('Count the bolts')
    expect(within(row.closest('li') as HTMLElement).getByRole('checkbox').getAttribute('aria-checked')).toBe('true')
    const n = calls.length
    ev.emit({ type: 'task', channelId: 'c1', taskId: 't1', action: 'updated' })
    await waitFor(() => expect(calls.length).toBe(n + 1))
  })
})
