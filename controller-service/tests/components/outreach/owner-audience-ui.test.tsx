import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement, type ReactNode } from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'

vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children?: ReactNode }) => createElement('a', { href, ...rest }, children) }))
const push = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/workflows/w1',
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => true }))
vi.mock('@/components/admin/kit/toast', () => ({ useActionToast: () => ({ success: vi.fn(), error: vi.fn() }) }))
vi.mock('@/components/admin/kit/list-filters', () => ({ ListFilters: () => createElement('div', { 'data-testid': 'list-filters' }) }))
vi.mock('@/components/admin/export/export-rows', () => ({ useExportRows: () => {} }))
// A native select shows every option, so a test can read the choices.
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
vi.mock('@xyflow/react', () => ({
  ReactFlow: ({ nodes, nodeTypes, children }: any) => (
    <div data-testid="canvas">
      {nodes.map((n: any) => {
        const C = nodeTypes[n.type]
        return <C key={n.id} id={n.id} data={n.data} selected={!!n.selected} />
      })}
      {children}
    </div>
  ),
  ReactFlowProvider: ({ children }: any) => children,
  Background: () => null,
  Controls: () => null,
  MiniMap: () => null,
  Handle: () => null,
  Position: { Left: 'left', Right: 'right' },
  MarkerType: { ArrowClosed: 'arrowclosed' },
  applyNodeChanges: (_c: unknown, n: unknown) => n,
  applyEdgeChanges: (_c: unknown, e: unknown) => e,
  useReactFlow: () => ({ screenToFlowPosition: (p: unknown) => p, fitView: () => {} }),
}))
vi.mock('@xyflow/react/dist/style.css', () => ({}))

import SkillTemplates, { type Template } from '@controller/app/(controller)/controller/workflows/SkillTemplates'
import { BLANK } from '@controller/app/(controller)/controller/workflows/OutreachSkillsClient'
import OutreachContactsClient from '@controller/app/(controller)/controller/workflows/OutreachContactsClient'
import { AUDIENCE_LABEL, CONTACT_KINDS, TRIGGER_LABEL } from '@controller/app/(controller)/controller/workflows/shared'
import { GROUPS, templateUse, USE_LABEL } from '@controller/app/(controller)/controller/workflows/template-groups'
import WorkflowsClient from '@controller/components/outreach/workflows/WorkflowsClient'
import WorkflowEditorClient from '@controller/components/outreach/workflows/WorkflowEditorClient'
import Inspector, { visibleFields } from '@controller/components/outreach/workflows/Inspector'
import InputsGrid from '@controller/components/outreach/executions/InputsGrid'
import { nodeSummary } from '@controller/components/outreach/workflows/graph-utils'
import type { Options } from '@controller/components/outreach/workflows/types'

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
      return { ok: !(body && typeof body === 'object' && 'error' in (body as object)), status: 200, json: async () => body, text: async () => JSON.stringify(body) } as Response
    })
  )
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('Agents tab: Store owners group', () => {
  const tpl = (o: object): Template => ({ slug: 'x', title: 'X', description: 'd', content: '---\nname: x\n---\nhi', audience: 'lead', channels: ['whatsapp'], trigger: null, toolCount: 3, ...o })
  const templates = [
    tpl({ slug: 'lead-qualifier', title: 'Lead qualifier', description: 'Qualifies a lead' }),
    tpl({ slug: 'owner-onboarding-coach', title: 'Owner onboarding coach', audience: 'owner', description: 'Next setup step' }),
    tpl({ slug: 'owner-kyb-followup', title: 'Owner KYB follow-up', audience: 'owner', description: 'Missing documents' }),
    tpl({ slug: 'owner-trial-conversion', title: 'Owner trial conversion', audience: 'owner', description: 'Trial ending' }),
    tpl({ slug: 'owner-support-desk', title: 'Owner support desk', audience: 'owner', description: 'Answers owners' }),
    tpl({ slug: 'payment-reminder', title: 'Payment reminder', audience: 'shopper', description: 'Chases a failed payment', trigger: { event: 'payment.failed', delayMinutes: 120 } }),
    tpl({ slug: 'win-back', title: 'Win-back', audience: 'shopper', description: 'Re-engages a lapsed customer' }),
  ]

  it('has Business leads then Store owners, with the owner uses Onboarding, Compliance, Billing and Support', () => {
    expect(GROUPS.map(g => g.audience)).toEqual(['lead', 'owner'])
    expect(GROUPS.find(g => g.audience === 'owner')).toMatchObject({ label: 'Store owners', uses: ['onboarding', 'compliance', 'billing', 'support'] })
    render(<SkillTemplates templates={templates} canWrite onUse={() => {}} onDownload={() => {}} />)
    expect(screen.getAllByRole('heading', { level: 4 }).map(h => h.textContent)).toEqual(['Business leads', 'Store owners'])
    const section = screen.getByText('Store owners').closest('section') as HTMLElement
    for (const use of ['Onboarding', 'Compliance', 'Billing', 'Support']) expect(within(section).getByText(use)).toBeTruthy()
    for (const title of ['Owner onboarding coach', 'Owner KYB follow-up', 'Owner trial conversion', 'Owner support desk']) expect(within(section).getByText(title)).toBeTruthy()
  })

  it('offers no Shoppers group and no shopper template', () => {
    render(<SkillTemplates templates={templates} canWrite onUse={() => {}} onDownload={() => {}} />)
    expect(screen.queryByText('Shoppers')).toBeNull()
    expect(screen.queryByText('Payment reminder')).toBeNull()
    expect(screen.queryByText('Win-back')).toBeNull()
    expect(screen.queryByText('Payments & orders')).toBeNull()
  })

  it('searching only finds offered templates, and says so when only shopper ones would match', () => {
    render(<SkillTemplates templates={templates} canWrite onUse={() => {}} onDownload={() => {}} />)
    const box = screen.getByLabelText('Search templates')
    fireEvent.change(box, { target: { value: 'billing' } })
    expect(screen.getByText('Owner trial conversion')).toBeTruthy()
    expect(screen.queryByText('Lead qualifier')).toBeNull()
    fireEvent.change(box, { target: { value: 'lapsed' } })
    expect(screen.getByText('No templates match "lapsed".')).toBeTruthy()
  })

  it('shows "No templates available" when only shopper templates exist', () => {
    render(<SkillTemplates templates={templates.filter(t => t.audience === 'shopper')} canWrite onUse={() => {}} onDownload={() => {}} />)
    expect(screen.getByText('No templates available.')).toBeTruthy()
  })

  it('maps each owner agent and owner event to its use', () => {
    expect(templateUse({ slug: 'owner-onboarding-coach' })).toBe('onboarding')
    expect(templateUse({ slug: 'owner-whatsapp-link-helper' })).toBe('onboarding')
    expect(templateUse({ slug: 'owner-domain-helper' })).toBe('onboarding')
    expect(templateUse({ slug: 'owner-kyb-followup' })).toBe('compliance')
    expect(templateUse({ slug: 'owner-trial-conversion' })).toBe('billing')
    expect(templateUse({ slug: 'owner-wallet-topup' })).toBe('billing')
    expect(templateUse({ slug: 'owner-support-desk' })).toBe('support')
    expect(templateUse({ slug: 'owner-store-reactivation' })).toBe('support')
    expect(templateUse({ slug: 'unlisted', trigger: { event: 'wallet.low' } })).toBe('billing')
    expect(USE_LABEL.compliance).toBe('Compliance')
    expect(USE_LABEL.billing).toBe('Billing')
  })

  it('labels the owner audience and the platform events', () => {
    expect(AUDIENCE_LABEL.owner).toBe('Store owner')
    expect(AUDIENCE_LABEL.shopper).toBe('Shopper')
    expect(TRIGGER_LABEL['wallet.low']).toBe('Wallet low')
    expect(TRIGGER_LABEL['kyb.rejected']).toBe('Verification rejected')
  })

  it('a new blank agent starts as a lead agent, not a shopper one', () => {
    expect(BLANK).toContain('audience: lead')
    expect(BLANK).not.toMatch(/shopper|customer_phone|getJob|setOutcome/)
  })
})

describe('new workflow', () => {
  const wfRow = (o: object) => ({ id: 'w1', tenant_id: null, slug: 's', name: 'A flow', description: null, scope: 'outreach', status: 'paused', current_version_id: 'v1', created_by: null, archived_at: null, runs: {}, today: { completed: 0, failed: 0 }, trigger: 'trigger.manual', ...o })

  it('has no audience choice and creates with just a name', async () => {
    routes = {
      'GET /api/admin/ecom/outreach/workflows/templates': () => ({ templates: [] }),
      'GET /api/admin/ecom/outreach/workflows': () => ({ workflows: [] }),
      'POST /api/admin/ecom/outreach/workflows': () => ({ workflow: { id: 'new1' } }),
    }
    render(<WorkflowsClient />)
    fireEvent.click(await screen.findByRole('button', { name: 'New workflow' }))
    await screen.findByLabelText('Workflow name')
    expect(screen.queryByLabelText('Audience')).toBeNull()
    fireEvent.change(screen.getByLabelText('Workflow name'), { target: { value: 'Owner flow' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create workflow' }))
    await waitFor(() => expect(push).toHaveBeenCalledWith('/workflows/new1'))
    expect(JSON.parse(calls.find(c => c.init?.method === 'POST')!.init!.body as string)).toEqual({ name: 'Owner flow' })
  })

  it('lists every template and sends only its key', async () => {
    routes = {
      'GET /api/admin/ecom/outreach/workflows/templates': () => ({
        templates: [
          { key: 'owner-wallet-low', name: 'Wallet low → top up', description: 'Tops up', graph: { nodes: [], edges: [] } },
          { key: 'cod-confirm', name: 'COD confirmation', description: 'Confirm COD orders', graph: { nodes: [], edges: [] } },
        ],
      }),
      'GET /api/admin/ecom/outreach/workflows': () => ({ workflows: [] }),
      'POST /api/admin/ecom/outreach/workflows': () => ({ workflow: { id: 'new2' } }),
    }
    render(<WorkflowsClient />)
    fireEvent.click(await screen.findByRole('button', { name: 'New workflow' }))
    const pick = await screen.findByRole('radio', { name: /Wallet low/ })
    expect(screen.getByRole('radio', { name: /COD confirmation/ })).toBeTruthy()
    fireEvent.click(pick)
    fireEvent.change(screen.getByLabelText('Workflow name'), { target: { value: 'Wallet' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create workflow' }))
    await waitFor(() => expect(push).toHaveBeenCalledWith('/workflows/new2'))
    expect(JSON.parse(calls.find(c => c.init?.method === 'POST')!.init!.body as string)).toEqual({ name: 'Wallet', templateKey: 'owner-wallet-low' })
  })

  it('shows no audience badge on a workflow row', async () => {
    routes = { 'GET /api/admin/ecom/outreach/workflows': () => ({ workflows: [wfRow({ id: 'w1', name: 'Wallet flow', trigger: 'trigger.event' })] }) }
    render(<WorkflowsClient />)
    const row = await screen.findByTestId('workflow-w1')
    expect(within(row).queryByText(/Store owner|Shopper|Lead/)).toBeNull()
  })
})

describe('workflow editor', () => {
  const node = (id: string, type: string, config: Record<string, unknown> = {}) => ({ id, type, config, position: { x: 0, y: 0 } })

  it('has no audience control', async () => {
    const detail = { workflow: { id: 'w1', name: 'Flow', status: 'draft', scope: 'outreach', current_version_id: null, archived_at: null, draft_graph: { nodes: [node('t', 'trigger.manual')], edges: [] } }, versions: [] }
    routes = {
      'GET /api/admin/ecom/outreach/workflows/w1/runs': () => ({ runs: [] }),
      'GET /api/admin/ecom/outreach/workflows/options': () => ({ agents: [], lists: [], whatsappTemplates: [], smsTemplates: [], tools: [] }),
      'GET /api/admin/ecom/outreach/workflows/w1': () => detail,
    }
    render(<WorkflowEditorClient workflowId="w1" />)
    await screen.findByLabelText('Workflow name')
    expect(screen.queryByLabelText('Audience')).toBeNull()
  })
})

describe('event trigger', () => {
  const options: Options = { agents: [], lists: [], whatsappTemplates: [], smsTemplates: [], tools: [] }
  const trigger = (event?: string) => ({ id: 'start', type: 'trigger.event', config: event ? { event } : {}, position: { x: 0, y: 0 } })
  const specs = [{ key: 'event', label: 'Event', kind: 'select' as const, options: [] }, { key: 'days', label: 'Days', kind: 'number' as const }]

  it('offers the store and the platform events in one list, labelled by side', () => {
    render(<Inspector node={trigger()} nodeIds={[]} options={options} onChange={() => {}} onDelete={() => {}} />)
    const labels = [...screen.getByLabelText('Event').querySelectorAll('option')].map(o => o.textContent as string)
    expect(labels[0]).toBe('Choose…')
    expect(labels).toContain('Store: Order delivered')
    expect(labels).toContain('Store: Payment failed')
    expect(labels).toContain('Platform: Trial ending soon')
    expect(labels).toContain('Platform: Wallet balance low')
    expect(labels.filter(l => l.startsWith('Store: ')).length).toBe(5)
    expect(labels.filter(l => l.startsWith('Platform: ')).length).toBe(7)
  })

  it('asks for days only for the events that use them, with the default in the help', () => {
    const keys = (event: string) => visibleFields(trigger(event), specs).map(f => f.key)
    expect(keys('trial.ending')).toEqual(['event', 'days'])
    expect(keys('wallet.low')).toEqual(['event'])
    expect(keys('store.inactive')).toEqual(['event', 'days'])
    expect(keys('order.delivered')).toEqual(['event'])
    render(<Inspector node={trigger('trial.ending')} nodeIds={[]} options={options} onChange={() => {}} onDelete={() => {}} />)
    expect(screen.getByLabelText('Days')).toBeTruthy()
    expect(screen.getByText(/Starts when the trial ends within this many days\. Default 3\./)).toBeTruthy()
  })

  it('other nodes keep their fields, and the canvas card names the event', () => {
    const fields = [{ key: 'text', label: 'Message', kind: 'textarea' as const }]
    expect(visibleFields({ id: 'x', type: 'whatsapp.text', config: {}, position: { x: 0, y: 0 } }, fields)).toEqual(fields)
    expect(nodeSummary(trigger('kyb.rejected') as never)).toBe('Verification rejected')
    expect(nodeSummary(trigger('order.delivered') as never)).toBe('Order delivered')
    expect(nodeSummary(trigger() as never)).toBe('Pick an event')
  })
})

describe('Contacts tab kind filter', () => {
  const lead = { id: 'c1', program: 'showcase-offer', phone: '+919876543210', business_name: 'Acme Sweets', owner_name: null, city: 'Pune', language: 'en', status: 'interested', attempts: 0, next_attempt_at: null, showcase_site_id: null, kind: 'lead' }
  const owner = { ...lead, id: 'c2', program: 'owners', business_name: 'Ravi Stores', kind: 'owner', city: null }

  it('shows business leads first and the store owners on the other kind, from their own program', async () => {
    routes = {
      'GET /api/admin/ecom/outreach/contacts': () => ({ rows: [lead], total: 1, page: 1, pageSize: 50 }),
    }
    render(<OutreachContactsClient />)
    const group = screen.getByRole('radiogroup', { name: 'Contact kind' })
    expect(within(group).getAllByRole('radio').map(r => r.textContent)).toEqual(CONTACT_KINDS.map(k => k.label))
    expect(within(group).getByRole('radio', { name: 'Business leads' }).getAttribute('aria-checked')).toBe('true')
    await waitFor(() => expect(calls.length).toBeGreaterThan(0))
    expect(calls[0].url).not.toContain('program=')
    expect((await screen.findAllByText('Acme Sweets')).length).toBeGreaterThan(0)

    routes['GET /api/admin/ecom/outreach/contacts'] = () => ({ rows: [owner], total: 1, page: 1, pageSize: 50 })
    fireEvent.click(within(group).getByRole('radio', { name: 'Store owners' }))
    await waitFor(() => expect(calls.some(c => c.url.includes('program=owners'))).toBe(true))
    expect((await screen.findAllByText('Ravi Stores')).length).toBeGreaterThan(0)
    expect(within(group).getByRole('radio', { name: 'Store owners' }).getAttribute('aria-checked')).toBe('true')
    expect(screen.getByText('Store')).toBeTruthy()
    expect(screen.queryByText('Business')).toBeNull()
  })
})

describe('execution inputs', () => {
  it('asks for the typed fields the trigger declares, with no store or owner picker', () => {
    const inputs = [
      { name: 'business_name', label: 'Business name', type: 'text' as const, required: true },
      { name: 'phone', type: 'phone' as const, required: true },
      { name: 'google_rating', type: 'number' as const },
    ]
    render(<InputsGrid inputs={inputs} rows={[{ business_name: '', phone: '', google_rating: '' }]} onChange={() => {}} />)
    expect(screen.getByLabelText('Business name row 1')).toBeTruthy()
    expect(screen.getByLabelText('Google rating row 1')).toBeTruthy()
    expect(screen.queryByText(/Store \(name or id\)/)).toBeNull()
    expect(screen.queryByPlaceholderText(/Search stores/)).toBeNull()
  })
})
