import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement, type ReactNode } from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'

vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children?: ReactNode }) => createElement('a', { href, ...rest }, children) }))
const push = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }) }))
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => true }))

import WorkflowsClient from '@controller/components/outreach/workflows/WorkflowsClient'
import { TABS } from '@controller/app/(controller)/controller/outreach/shared'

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
  id: 'w1', tenant_id: null, slug: 'one', name: 'Intro to leads', description: null, audience: 'lead', scope: 'outreach', status: 'paused', current_version_id: 'v1', created_by: null,
  created_at: '', updated_at: '', archived_at: null, trigger: 'trigger.list', runs: { running: 2, waiting: 5, completed: 11, failed: 1 }, ...o,
})

describe('Workflows tab', () => {
  it('is the first tab', () => {
    expect(TABS[0]).toEqual({ id: 'workflows', label: 'Workflows' })
  })

  it('shows a card per workflow with trigger, audience, status and run counts, hiding archived and other scopes', async () => {
    routes = {
      [`GET ${API}`]: () => ({ workflows: [wf(), wf({ id: 'w2', name: 'Archived one', archived_at: '2026-01-01' }), wf({ id: 'w3', name: 'Store flow', scope: 'store' })] }),
    }
    render(<WorkflowsClient />)
    const card = await screen.findByTestId('workflow-w1')
    expect(within(card).getByText('Intro to leads').closest('a')!.getAttribute('href')).toBe('/outreach/workflows/w1')
    expect(within(card).getByText(/List · Lead/)).toBeTruthy()
    expect(within(card).getAllByText('Paused').length).toBeGreaterThan(0)
    for (const [label, n] of [['Open', '2'], ['Waiting', '5'], ['Done', '11'], ['Failed', '1']]) expect(within(card).getByText(label).previousElementSibling!.textContent).toBe(n)
    expect(screen.queryByText('Archived one')).toBeNull()
    expect(screen.queryByText('Store flow')).toBeNull()
  })

  it('activates and pauses per workflow, and an unpublished draft cannot be switched on', async () => {
    routes = {
      [`GET ${API}`]: () => ({ workflows: [wf(), wf({ id: 'w4', name: 'Draft one', current_version_id: null, status: 'draft' })] }),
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

  it('creates from an inline template picker and opens the editor', async () => {
    routes = {
      [`GET ${API}/templates`]: () => ({ templates: [{ key: 'cod-confirm', name: 'COD confirmation', description: 'Confirm COD orders', audience: 'shopper', graph: { nodes: [], edges: [] } }] }),
      [`GET ${API}`]: () => ({ workflows: [] }),
      [`POST ${API}`]: () => ({ workflow: { id: 'new1' } }),
    }
    render(<WorkflowsClient />)
    fireEvent.click(await screen.findByRole('button', { name: 'New workflow' }))
    expect(await screen.findByText('Blank')).toBeTruthy()
    fireEvent.click(await screen.findByRole('radio', { name: /COD confirmation/ }))
    const create = screen.getByRole('button', { name: 'Create workflow' }) as HTMLButtonElement
    expect(create.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Workflow name'), { target: { value: 'COD flow' } })
    fireEvent.click(create)
    await waitFor(() => expect(push).toHaveBeenCalledWith('/outreach/workflows/new1'))
    expect(JSON.parse(calls.find(c => c.init?.method === 'POST')!.init!.body as string)).toEqual({ name: 'COD flow', templateKey: 'cod-confirm', audience: 'shopper' })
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
})
