import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement, type ReactNode } from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'

vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children?: ReactNode }) => createElement('a', { href, ...rest }, children) }))
const push = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }) }))
const canWrite = vi.hoisted(() => ({ value: true }))
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => canWrite.value }))
vi.mock('@/components/admin/AdminSelect', () => ({
  default: ({ value, onChange, options, placeholder, ...rest }: { value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; placeholder?: string }) => (
    <select aria-label={(rest as { ariaLabel?: string }).ariaLabel} value={value} onChange={e => onChange(e.target.value)}>
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {options.map(o => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  ),
}))

import WorkflowsClient from '@controller/components/outreach/workflows/WorkflowsClient'

// WP4.3: tags, folders, search, the archive view with restore, and templates that go through the setup step.

const API = '/api/admin/ecom/outreach/workflows'
const calls: { url: string; init?: RequestInit }[] = []
let routes: Record<string, (init?: RequestInit) => unknown> = {}

beforeEach(() => {
  calls.length = 0
  push.mockClear()
  canWrite.value = true
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init })
      const key = Object.keys(routes).find(k => `${init?.method ?? 'GET'} ${url}` === k) ?? Object.keys(routes).find(k => `${init?.method ?? 'GET'} ${url}`.startsWith(k))
      const body = key ? routes[key](init) : { error: 'no route' }
      return { ok: !(body && typeof body === 'object' && 'error' in (body as object)), json: async () => body } as Response
    }),
  )
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const wf = (o: object = {}) => ({
  id: 'w1', tenant_id: null, slug: 'one', name: 'Intro to leads', description: null, audience: 'lead', scope: 'outreach', status: 'paused', published: true, created_by: null,
  created_at: '', updated_at: '', archived_at: null, trigger: 'trigger.list', runs: {}, tags: [], folder: null, ...o,
})
const facets = { tags: ['sales', 'whatsapp'], folders: ['Q1'] }
const lastList = () => [...calls].reverse().find(c => (c.init?.method ?? 'GET') === 'GET' && c.url.startsWith(API) && !c.url.includes('/templates'))!.url

describe('list organisation', () => {
  it('shows the tags and folder on each card', async () => {
    routes = { [`GET ${API}`]: () => ({ workflows: [wf({ tags: ['sales', 'whatsapp'], folder: 'Q1' })], facets }) }
    render(<WorkflowsClient />)
    const card = await screen.findByTestId('workflow-w1')
    expect(within(within(card).getByTestId('tags-w1')).getAllByText(/sales|whatsapp/)).toHaveLength(2)
    expect(within(card).getByText(/· Q1/)).toBeTruthy()
  })

  it('filters by tag, by folder and by search text through the list API', async () => {
    routes = { [`GET ${API}`]: () => ({ workflows: [wf()], facets }) }
    render(<WorkflowsClient />)
    await screen.findByTestId('workflow-w1')
    expect(lastList()).toBe(API)

    fireEvent.click(screen.getByRole('button', { name: 'sales' }))
    await waitFor(() => expect(lastList()).toBe(`${API}?tag=sales`))
    fireEvent.click(screen.getByRole('button', { name: 'whatsapp' }))
    await waitFor(() => expect(lastList()).toBe(`${API}?tag=sales&tag=whatsapp`))
    fireEvent.click(screen.getByRole('button', { name: 'sales' }))
    await waitFor(() => expect(lastList()).toBe(`${API}?tag=whatsapp`))

    fireEvent.change(screen.getByLabelText('Folder'), { target: { value: 'Q1' } })
    await waitFor(() => expect(lastList()).toBe(`${API}?tag=whatsapp&folder=Q1`))
    fireEvent.change(screen.getByLabelText('Folder'), { target: { value: '__none' } })
    await waitFor(() => expect(lastList()).toBe(`${API}?tag=whatsapp&folder=`))
    fireEvent.change(screen.getByLabelText('Folder'), { target: { value: '' } })

    fireEvent.change(screen.getByLabelText('Search workflows'), { target: { value: 'intro' } })
    await waitFor(() => expect(lastList()).toBe(`${API}?tag=whatsapp&q=intro`))
  })

  it('says when nothing matches', async () => {
    routes = { [`GET ${API}?q=zzz`]: () => ({ workflows: [], facets }), [`GET ${API}`]: () => ({ workflows: [wf()], facets }) }
    render(<WorkflowsClient />)
    await screen.findByTestId('workflow-w1')
    fireEvent.change(screen.getByLabelText('Search workflows'), { target: { value: 'zzz' } })
    expect(await screen.findByText('No workflow matches.')).toBeTruthy()
  })

  it('edits tags and folder from the card with a PATCH on the list route', async () => {
    routes = { [`GET ${API}`]: () => ({ workflows: [wf({ tags: ['sales'], folder: 'Q1' })], facets }), [`PATCH ${API}`]: () => ({ workflow: { id: 'w1' } }) }
    render(<WorkflowsClient />)
    const card = await screen.findByTestId('workflow-w1')
    fireEvent.click(within(card).getByRole('button', { name: 'Tags and folder' }))
    const editor = within(card).getByTestId('labels-w1')
    fireEvent.change(within(editor).getByLabelText('Tags'), { target: { value: 'sales, onboarding' } })
    fireEvent.change(within(editor).getByLabelText('Folder name'), { target: { value: '' } })
    fireEvent.click(within(editor).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls.some(c => c.init?.method === 'PATCH')).toBe(true))
    expect(JSON.parse(calls.find(c => c.init?.method === 'PATCH')!.init!.body as string)).toEqual({ id: 'w1', tags: ['sales', 'onboarding'], folder: null })
    await waitFor(() => expect(screen.queryByTestId('labels-w1')).toBeNull())
  })

  it('without the write scope there is no editing, archiving or restoring', async () => {
    canWrite.value = false
    routes = { [`GET ${API}`]: () => ({ workflows: [wf()], facets }) }
    render(<WorkflowsClient />)
    const card = await screen.findByTestId('workflow-w1')
    expect(within(card).queryByRole('button', { name: 'Tags and folder' })).toBeNull()
    expect(within(card).queryByRole('button', { name: 'Archive' })).toBeNull()
  })
})

describe('archive view', () => {
  it('lists archived workflows with a restore button instead of the live controls, and restores one', async () => {
    routes = {
      [`GET ${API}?archived=1`]: () => ({ workflows: [wf({ id: 'w9', name: 'Old flow', archived_at: '2026-11-01T00:00:00Z' })], facets: { tags: [], folders: [] } }),
      [`GET ${API}`]: () => ({ workflows: [wf()], facets }),
      [`POST ${API}/w9/restore`]: () => ({ workflow: { id: 'w9' } }),
    }
    render(<WorkflowsClient />)
    await screen.findByTestId('workflow-w1')
    fireEvent.click(within(screen.getByTestId('list-filters')).getByRole('button', { name: 'Archive' }))
    const card = await screen.findByTestId('workflow-w9')
    expect(screen.queryByTestId('workflow-w1')).toBeNull()
    expect(within(card).queryByRole('switch')).toBeNull()
    expect(within(card).queryByRole('button', { name: 'Archive' })).toBeNull()
    expect(within(card).getByText(/Restoring brings it back paused/)).toBeTruthy()
    fireEvent.click(within(card).getByRole('button', { name: 'Restore' }))
    await waitFor(() => expect(calls.some(c => c.url === `${API}/w9/restore` && c.init?.method === 'POST')).toBe(true))
  })

  it('says when the archive is empty', async () => {
    routes = { [`GET ${API}?archived=1`]: () => ({ workflows: [], facets: { tags: [], folders: [] } }), [`GET ${API}`]: () => ({ workflows: [wf()], facets }) }
    render(<WorkflowsClient />)
    await screen.findByTestId('workflow-w1')
    fireEvent.click(within(screen.getByTestId('list-filters')).getByRole('button', { name: 'Archive' }))
    expect(await screen.findByText('Nothing archived here.')).toBeTruthy()
  })
})

describe('creating from a template', () => {
  const tpl = {
    key: 'hot-lead-routing',
    name: 'Hot lead routing',
    description: 'Scores a lead',
    audience: 'lead',
    category: 'Sales',
    trigger: 'trigger.manual',
    requirements: [{ kind: 'agent', name: 'lead-qualifier' }],
  }
  const setupRoutes = () => ({
    [`GET ${API}/templates`]: () => ({ templates: [tpl], libraryAgents: ['lead-qualifier'] }),
    [`GET ${API}/options`]: () => ({ agents: [{ id: 'a1', slug: 'lead-qualifier', title: 'Lead qualifier', status: 'active', audience: 'lead' }], lists: [], workflows: [], whatsappTemplates: [], smsTemplates: [], tools: [] }),
    [`GET ${API}/secrets`]: () => ({ secrets: [] }),
    [`POST ${API}/templates`]: () => ({ workflow: { id: 'draft7' } }),
    [`GET ${API}`]: () => ({ workflows: [], facets: { tags: [], folders: [] } }),
  })

  it('a sample with requirements opens the setup step first, and the draft opens after it', async () => {
    routes = setupRoutes()
    render(<WorkflowsClient />)
    fireEvent.click(await screen.findByRole('button', { name: 'New workflow' }))
    fireEvent.click(await screen.findByRole('radio', { name: /Hot lead routing/ }))
    expect(screen.getByText('Sales')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Workflow name'), { target: { value: 'My routing' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create workflow' }))
    expect(await screen.findByTestId('template-setup')).toBeTruthy()
    expect(calls.some(c => c.url === API && c.init?.method === 'POST')).toBe(false)
    const row = await screen.findByTestId('req-agent:lead-qualifier')
    expect(within(row).getByText('Matched')).toBeTruthy()
    fireEvent.click(screen.getAllByRole('button', { name: 'Create workflow' })[0])
    await waitFor(() => expect(push).toHaveBeenCalledWith('/workflows/draft7'))
    expect(JSON.parse(calls.find(c => c.url === `${API}/templates` && c.init?.method === 'POST')!.init!.body as string)).toEqual({ key: 'hot-lead-routing', name: 'My routing', choices: { 'agent:lead-qualifier': { use: 'a1' } } })
  })

  it('cancelling the setup returns to the picker', async () => {
    routes = setupRoutes()
    render(<WorkflowsClient />)
    fireEvent.click(await screen.findByRole('button', { name: 'New workflow' }))
    fireEvent.click(await screen.findByRole('radio', { name: /Hot lead routing/ }))
    fireEvent.change(screen.getByLabelText('Workflow name'), { target: { value: 'My routing' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create workflow' }))
    await screen.findByTestId('template-setup')
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(await screen.findByTestId('new-workflow')).toBeTruthy()
  })
})
