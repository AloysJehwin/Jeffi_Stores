import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement, type ReactNode } from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'

vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children?: ReactNode }) => createElement('a', { href, ...rest }, children) }))
const push = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }) }))
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => true }))

import WorkflowsClient, { filterTemplates } from '@controller/components/outreach/workflows/WorkflowsClient'
import { TABS } from '@controller/app/(controller)/controller/workflows/shared'

const calls: { url: string; init?: RequestInit }[] = []
let routes: Record<string, (init?: RequestInit) => unknown> = {}

beforeEach(() => {
  calls.length = 0
  push.mockClear()
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init })
      const key = Object.keys(routes).find(k => `${init?.method ?? 'GET'} ${url}`.startsWith(k))
      const body = key ? routes[key](init) : { error: 'no route' }
      return { ok: !(body && typeof body === 'object' && 'error' in (body as object)), json: async () => body } as Response
    }),
  )
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const API = '/api/admin/ecom/outreach/workflows'
const wf = (o: object = {}) => ({
  id: 'w1', tenant_id: null, slug: 'one', name: 'Intro to leads', description: null, scope: 'outreach', status: 'paused', published: true, created_by: null,
  created_at: '', updated_at: '', archived_at: null, trigger: 'trigger.list', runs: { running: 2, waiting: 5, completed: 11, failed: 1 }, ...o,
})

describe('Workflows tab', () => {
  it('is the first tab', () => {
    expect(TABS[0]).toEqual({ id: 'workflows', label: 'Workflows' })
  })

  it('shows a card per workflow with trigger, status and run counts, hiding archived and other scopes', async () => {
    routes = {
      [`GET ${API}`]: () => ({ workflows: [wf(), wf({ id: 'w2', name: 'Archived one', archived_at: '2026-01-01' }), wf({ id: 'w3', name: 'Store flow', scope: 'store' })] }),
    }
    render(<WorkflowsClient />)
    const card = await screen.findByTestId('workflow-w1')
    expect(within(card).getByText('Intro to leads').closest('a')!.getAttribute('href')).toBe('/workflows/w1')
    expect(within(card).getByText('List')).toBeTruthy()
    expect(within(card).getAllByText('Paused').length).toBeGreaterThan(0)
    for (const [label, n] of [['Open', '2'], ['Waiting', '5'], ['Done', '11'], ['Failed', '1']]) expect(within(card).getByText(label).previousElementSibling!.textContent).toBe(n)
    expect(screen.queryByText('Archived one')).toBeNull()
    expect(screen.queryByText('Store flow')).toBeNull()
  })

  it('activates and pauses per workflow, and an unpublished draft cannot be switched on', async () => {
    routes = {
      [`GET ${API}`]: () => ({ workflows: [wf(), wf({ id: 'w4', name: 'Draft one', published: false, status: 'draft' })] }),
      [`POST ${API}/w1/status`]: () => ({ workflow: { id: 'w1', status: 'active' } }),
    }
    render(<WorkflowsClient />)
    const card = await screen.findByTestId('workflow-w1')
    fireEvent.click(within(card).getByRole('switch'))
    await waitFor(() => expect(calls.some(c => c.url === `${API}/w1/status`)).toBe(true))
    expect(JSON.parse(calls.find(c => c.url === `${API}/w1/status`)!.init!.body as string)).toEqual({ status: 'active' })
    const draft = screen.getByTestId('workflow-w4')
    expect((within(draft).getByRole('switch') as HTMLButtonElement).disabled).toBe(true)
    expect(within(draft).getByText('Publish it to activate')).toBeTruthy()
  })

  it('offers no audience choice when creating, and creates a blank workflow with just its name', async () => {
    routes = { [`GET ${API}/templates`]: () => ({ templates: [] }), [`GET ${API}`]: () => ({ workflows: [] }), [`POST ${API}`]: () => ({ workflow: { id: 'blank1' } }) }
    render(<WorkflowsClient />)
    fireEvent.click(await screen.findByRole('button', { name: 'New workflow' }))
    expect(screen.queryByLabelText('Audience')).toBeNull()
    fireEvent.change(await screen.findByLabelText('Workflow name'), { target: { value: 'Mine' } })
    fireEvent.click(screen.getByRole('radio', { name: /Blank/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Create workflow' }))
    await waitFor(() => expect(push).toHaveBeenCalledWith('/workflows/blank1'))
    expect(JSON.parse(calls.find(c => c.init?.method === 'POST')!.init!.body as string)).toEqual({ name: 'Mine' })
  })

  it('narrows the template picker by search and category, keeping Blank', async () => {
    const t = (key: string, name: string, category: string) => ({ key, name, description: `${name} flow`, category, graph: { nodes: [], edges: [] } })
    const all = [t('a', 'Invoice reminders', 'Billing'), t('b', 'Incident escalation', 'Operations'), t('c', 'Daily ops digest', 'Operations')]
    routes = { [`GET ${API}/templates`]: () => ({ templates: all }), [`GET ${API}`]: () => ({ workflows: [] }) }
    render(<WorkflowsClient />)
    fireEvent.click(await screen.findByRole('button', { name: 'New workflow' }))
    await screen.findByRole('radio', { name: /Invoice reminders/ })
    fireEvent.change(screen.getByLabelText('Search templates'), { target: { value: 'incident' } })
    expect(screen.getAllByRole('radio').map(r => r.textContent)).toEqual([expect.stringMatching(/^Blank/), expect.stringMatching(/^Incident escalation/)])
    expect(filterTemplates(all, 'Operations', '').map(x => x.key)).toEqual(['b', 'c'])
    expect(filterTemplates(all, 'Operations', 'digest').map(x => x.key)).toEqual(['c'])
    expect(filterTemplates(all, '', 'billing').map(x => x.key)).toEqual(['a'])
  })

  it('creates from an inline template picker and opens the editor', async () => {
    routes = {
      [`GET ${API}/templates`]: () => ({ templates: [{ key: 'owner-wallet-low', name: 'Wallet low top up', description: 'Tell owners to top up', graph: { nodes: [], edges: [] } }] }),
      [`GET ${API}`]: () => ({ workflows: [] }),
      [`POST ${API}`]: () => ({ workflow: { id: 'new1' } }),
    }
    render(<WorkflowsClient />)
    fireEvent.click(await screen.findByRole('button', { name: 'New workflow' }))
    expect(await screen.findByText('Blank')).toBeTruthy()
    fireEvent.click(await screen.findByRole('radio', { name: /Wallet low top up/ }))
    const create = screen.getByRole('button', { name: 'Create workflow' }) as HTMLButtonElement
    expect(create.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Workflow name'), { target: { value: 'Wallet flow' } })
    fireEvent.click(create)
    await waitFor(() => expect(push).toHaveBeenCalledWith('/workflows/new1'))
    expect(JSON.parse(calls.find(c => c.init?.method === 'POST')!.init!.body as string)).toEqual({ name: 'Wallet flow', templateKey: 'owner-wallet-low' })
  })

  it('archives after a confirm click', async () => {
    routes = { [`GET ${API}`]: () => ({ workflows: [wf()] }), [`DELETE ${API}/w1`]: () => ({ ok: true }) }
    render(<WorkflowsClient />)
    const card = await screen.findByTestId('workflow-w1')
    fireEvent.click(within(card).getByRole('button', { name: 'Archive' }))
    expect(calls.some(c => c.init?.method === 'DELETE')).toBe(false)
    fireEvent.click(within(card).getByRole('button', { name: 'Confirm archive' }))
    await waitFor(() => expect(calls.some(c => c.init?.method === 'DELETE')).toBe(true))
  })

  it('duplicates a workflow and opens the copy', async () => {
    routes = { [`GET ${API}`]: () => ({ workflows: [wf()] }), [`POST ${API}/w1/duplicate`]: () => ({ workflow: { id: 'copy1' } }) }
    render(<WorkflowsClient />)
    const card = await screen.findByTestId('workflow-w1')
    fireEvent.click(within(card).getByRole('button', { name: 'Duplicate' }))
    await waitFor(() => expect(push).toHaveBeenCalledWith('/workflows/copy1'))
  })

  it('exports through the download route', async () => {
    const assign = vi.fn()
    vi.stubGlobal('location', { ...window.location, assign })
    routes = { [`GET ${API}`]: () => ({ workflows: [wf()] }) }
    render(<WorkflowsClient />)
    fireEvent.click(within(await screen.findByTestId('workflow-w1')).getByRole('button', { name: 'Export' }))
    expect(assign).toHaveBeenCalledWith(`${API}/w1/export`)
  })

  it('imports a file: straight to the draft when everything resolved, a notice when something did not', async () => {
    const fileOf = (text: string) => new File([text], 'w.jeffi-workflow.json', { type: 'application/json' })
    // jsdom's File has no text() in some versions.
    const withText = (f: File, text: string) => Object.assign(f, { text: async () => text })
    routes = { [`GET ${API}`]: () => ({ workflows: [] }), [`POST ${API}/import`]: () => ({ workflow: { id: 'imp1', name: 'Showcase' }, unresolved: [] }) }
    render(<WorkflowsClient />)
    const input = (await screen.findByLabelText('Workflow file')) as HTMLInputElement
    const body = JSON.stringify({ format: 'jeffi-workflow', v: 1, workflow: { name: 'Showcase', graph: { nodes: [], edges: [] } } })
    fireEvent.change(input, { target: { files: [withText(fileOf(body), body)] } })
    await waitFor(() => expect(push).toHaveBeenCalledWith('/workflows/imp1'))
    expect(JSON.parse(calls.find(c => c.url === `${API}/import`)!.init!.body as string).format).toBe('jeffi-workflow')
    expect(screen.getByRole('button', { name: 'Import workflow' })).toBeTruthy()

    push.mockClear()
    routes[`POST ${API}/import`] = () => ({ workflow: { id: 'imp2', name: 'Showcase' }, unresolved: [{ kind: 'agent', name: 'showcase-offer', nodeId: 'a', field: 'skillId' }] })
    fireEvent.change(input, { target: { files: [withText(fileOf(body), body)] } })
    const notice = await screen.findByTestId('import-notice')
    expect(within(notice).getByText(/showcase-offer/)).toBeTruthy()
    expect(within(notice).getByRole('link', { name: 'Open the draft' }).getAttribute('href')).toBe('/workflows/imp2')
    expect(push).not.toHaveBeenCalled()
  })
})
