import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'

vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => true }))
vi.mock('@/components/admin/AdminSelect', () => ({
  default: ({ value, onChange, options, placeholder, ...rest }: { value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; placeholder?: string }) => (
    <select aria-label={(rest as { ariaLabel?: string }).ariaLabel} value={value} onChange={e => onChange(e.target.value)}>
      <option value="">{placeholder ?? ''}</option>
      {options.map(o => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  ),
}))

import TemplateSetup from '@controller/components/outreach/workflows/TemplateSetup'

const API = '/api/admin/ecom/outreach/workflows'
const calls: { url: string; init?: RequestInit }[] = []
let routes: Record<string, (init?: RequestInit) => { ok?: boolean; body: unknown }> = {}

beforeEach(() => {
  calls.length = 0
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init })
      const hit = routes[`${init?.method ?? 'GET'} ${url}`]
      const out = hit ? hit(init) : { ok: false, body: { error: 'no route' } }
      return { ok: out.ok !== false, json: async () => out.body } as Response
    }),
  )
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const options = {
  agents: [
    { id: 'a1', slug: 'lead-qualifier', title: 'Lead qualifier', status: 'active', audience: 'lead' },
    { id: 'a2', slug: 'my-support', title: 'My support', status: 'active', audience: 'shopper' },
  ],
  lists: [],
  workflows: [],
  whatsappTemplates: [{ slug: 'details_needed', name: 'Details needed' }],
  smsTemplates: [],
  tools: [],
}
const template = {
  key: 'hot-lead-routing',
  name: 'Hot lead routing',
  requirements: [
    { kind: 'agent', name: 'lead-qualifier' },
    { kind: 'agent', name: 'showcase-offer' },
    { kind: 'agent', name: 'customer-support' },
    { kind: 'whatsapp_template', name: 'details_needed' },
    { kind: 'secret', name: 'CRM_TOKEN' },
  ],
} as const

function setup(over: { secrets?: string[]; reqs?: readonly { kind: string; name: string }[] } = {}) {
  routes = {
    [`GET ${API}/options`]: () => ({ body: options }),
    [`GET ${API}/secrets`]: () => ({ body: { secrets: over.secrets ?? [] } }),
    [`POST ${API}/templates`]: () => ({ body: { workflow: { id: 'draft1' } } }),
  }
  const onCreated = vi.fn()
  const onCancel = vi.fn()
  const reqs = (over.reqs ?? template.requirements) as never
  render(<TemplateSetup template={{ ...template, requirements: reqs }} libraryAgents={['showcase-offer']} name="My flow" onCreated={onCreated} onCancel={onCancel} />)
  return { onCreated, onCancel }
}

const create = () => screen.getByRole('button', { name: 'Create workflow' }) as HTMLButtonElement

describe('TemplateSetup', () => {
  it('lists each requirement and matches what exists by name', async () => {
    setup()
    const row = await screen.findByTestId('req-agent:lead-qualifier')
    expect(within(row).getByText('Matched')).toBeTruthy()
    expect(within(await screen.findByTestId('req-whatsapp_template:details_needed')).getByText('Matched')).toBeTruthy()
    expect(within(screen.getByTestId('req-agent:showcase-offer')).getByText('Missing')).toBeTruthy()
    expect(within(screen.getByTestId('req-agent:customer-support')).getByText('Missing')).toBeTruthy()
    expect(create().disabled).toBe(true)
    expect(screen.getByRole('status').textContent).toContain('3 still to resolve')
  })

  it('shows a missing secret by name only and never asks for a value', async () => {
    setup()
    const row = await screen.findByTestId('req-secret:CRM_TOKEN')
    expect(within(row).getByText('Missing')).toBeTruthy()
    expect(within(row).getByText(/Only names are shown here, never values/)).toBeTruthy()
    expect(row.querySelector('input')).toBeNull()
  })

  it('offers the library only for an agent that has an entry, and says so for one that has not', async () => {
    setup()
    const lib = await screen.findByTestId('req-agent:showcase-offer')
    expect(within(lib).getByRole('button', { name: 'Create from library' })).toBeTruthy()
    const none = screen.getByTestId('req-agent:customer-support')
    expect(within(none).queryByRole('button', { name: 'Create from library' })).toBeNull()
    expect(within(none).getByText(/no library entry for this agent here, so pick an existing agent/)).toBeTruthy()
  })

  it('creates only once everything is picked, created or left, and sends the choices', async () => {
    const { onCreated } = setup()
    const lib = await screen.findByTestId('req-agent:showcase-offer')
    fireEvent.click(within(lib).getByRole('button', { name: 'Create from library' }))
    expect(within(lib).getByText('Will be created')).toBeTruthy()
    fireEvent.change(within(screen.getByTestId('req-agent:customer-support')).getByLabelText('Agent for customer-support'), { target: { value: 'a2' } })
    expect(within(screen.getByTestId('req-agent:customer-support')).getByText('Replaced')).toBeTruthy()
    expect(create().disabled).toBe(true)
    fireEvent.click(within(screen.getByTestId('req-secret:CRM_TOKEN')).getByRole('button', { name: 'Leave unconfigured' }))
    expect(create().disabled).toBe(false)
    expect(screen.getByRole('status').textContent).toContain('1 left unconfigured')
    fireEvent.click(create())
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith('draft1'))
    const post = calls.find(c => c.url === `${API}/templates` && c.init?.method === 'POST')!
    expect(JSON.parse(post.init!.body as string)).toEqual({
      key: 'hot-lead-routing',
      name: 'My flow',
      choices: {
        'agent:lead-qualifier': { use: 'a1' },
        'whatsapp_template:details_needed': { use: 'details_needed' },
        'agent:showcase-offer': { create: true },
        'agent:customer-support': { use: 'a2' },
        'secret:CRM_TOKEN': { leave: true },
      },
    })
  })

  it('a secret that is set needs nothing, and everything matched can be created at once', async () => {
    const reqs = [template.requirements[0], template.requirements[3], template.requirements[4]]
    setup({ secrets: ['CRM_TOKEN'], reqs })
    expect(within(await screen.findByTestId('req-secret:CRM_TOKEN')).getByText('Set')).toBeTruthy()
    expect(create().disabled).toBe(false)
    expect(screen.getByRole('status').textContent).toBe('Everything is resolved.')
  })

  it('shows the server error and keeps the setup open', async () => {
    const { onCreated } = setup({ reqs: [template.requirements[0]] })
    routes[`POST ${API}/templates`] = () => ({ ok: false, body: { error: 'Not set up yet: lead-qualifier' } })
    await screen.findByTestId('req-agent:lead-qualifier')
    fireEvent.click(create())
    expect(await screen.findByText('Not set up yet: lead-qualifier')).toBeTruthy()
    expect(onCreated).not.toHaveBeenCalled()
    expect(create().disabled).toBe(false)
  })

  it('cancels', async () => {
    const { onCancel } = setup()
    await screen.findByTestId('template-setup')
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onCancel).toHaveBeenCalled()
  })
})
