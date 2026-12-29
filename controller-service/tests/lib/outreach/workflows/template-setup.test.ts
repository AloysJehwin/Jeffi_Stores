// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ query: vi.fn(), insert: vi.fn(), createSkill: vi.fn() }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: h.query }) }))
vi.mock('@controller/lib/outreach/agent/skill/store', () => ({ getAgent: vi.fn(), createSkill: (...a: unknown[]) => h.createSkill(...a) }))
vi.mock('@controller/lib/outreach/agent/jobs', () => ({ contactProgram: (a: string) => `program-${a}` }))
vi.mock('@controller/lib/outreach/workflows/store', async importOriginal => {
  const real = await importOriginal<typeof import('@controller/lib/outreach/workflows/store')>()
  return { ...real, insertDraft: h.insert }
})

import { applyChoices, createFromTemplate, libraryAgentSlugs, TemplateUnresolved } from '@controller/lib/outreach/workflows/template-setup'
import { getWorkflowTemplate } from '@controller/lib/outreach/workflows/templates'
import type { RefMaps } from '@controller/lib/outreach/workflows/portable'

const actor = { id: 'u1', label: 'admin' }
const A = (slug: string) => `id-${slug}`

function installation(agents: string[]) {
  h.query.mockImplementation(async (sql: string) => {
    if (sql.includes('FROM outreach_skills')) return { rows: agents.map(slug => ({ id: A(slug), slug })) }
    return { rows: [] }
  })
}

const maps = (agents: string[]): RefMaps => ({
  agentSlugById: new Map(agents.map(s => [A(s), s])),
  agentIdBySlug: new Map(agents.map(s => [s, A(s)])),
  listNameById: new Map(),
  listIdByName: new Map(),
  workflowSlugById: new Map(),
  workflowIdBySlug: new Map(),
})

beforeEach(() => {
  vi.clearAllMocks()
  h.insert.mockImplementation(async (input: object) => ({ id: 'new1', ...input }))
  h.createSkill.mockResolvedValue({ skill: { id: 'created-1' } })
})

describe('applyChoices', () => {
  const support = getWorkflowTemplate('support-triage')!.file

  it('swaps in the agent the user picked, in the node, the router list and the router edge', () => {
    const m = maps(['callback-booking', 'shopping-assistant', 'my-support'])
    const out = applyChoices(support, { 'agent:customer-support': { use: A('my-support') } }, m, [])
    expect(out.unresolved).toEqual([])
    expect(out.graph.nodes.find(n => n.id === 'route')!.config.agents).toEqual(['my-support', 'shopping-assistant', 'callback-booking'])
    expect(out.graph.nodes.find(n => n.id === 'agent_customer_support')!.config.skillId).toBe('my-support')
    expect(out.graph.edges).toContainEqual(expect.objectContaining({ from: 'route', fromPort: 'my-support', to: 'refund' }))
    expect(out.graph.edges.some(e => e.from === 'route' && e.fromPort === 'customer-support')).toBe(false)
  })

  it('does not change the file it was given', () => {
    const before = JSON.stringify(support)
    applyChoices(support, { 'agent:customer-support': { leave: true } }, maps([]), [])
    expect(JSON.stringify(support)).toBe(before)
  })

  it('a pick that is not an agent here stays unresolved', () => {
    const out = applyChoices(support, { 'agent:customer-support': { use: 'ghost' } }, maps(['callback-booking', 'shopping-assistant']), [])
    expect(out.unresolved.map(r => r.name)).toEqual(['customer-support'])
  })

  it('names missing secrets, never values, and a left secret marks the steps that use it', () => {
    const file = JSON.parse(JSON.stringify(getWorkflowTemplate('review-after-delivery')!.file))
    file.template.requirements = [{ kind: 'secret', name: 'CRM_TOKEN' }]
    file.workflow.graph.nodes[1].config = { ...file.workflow.graph.nodes[1].config, header: 'Bearer {{secrets.CRM_TOKEN}}' }
    expect(applyChoices(file, {}, maps([]), []).unresolved).toEqual([{ kind: 'secret', name: 'CRM_TOKEN' }])
    expect(applyChoices(file, {}, maps([]), ['CRM_TOKEN']).unresolved).toEqual([])
    const left = applyChoices(file, { 'secret:CRM_TOKEN': { leave: true } }, maps([]), [])
    expect(left.unconfigured).toEqual([{ nodeId: 'wait', kind: 'secret', name: 'CRM_TOKEN' }])
  })

  it('a template needs a pick or a leave; an agent can be created only when the library has it', () => {
    const cod = getWorkflowTemplate('cod-confirm')!.file
    expect(applyChoices(cod, {}, maps([]), []).unresolved).toEqual([{ kind: 'whatsapp_template', name: 'order/cod_confirm' }])
    expect(applyChoices(cod, { 'whatsapp_template:order/cod_confirm': { use: 'order_confirmed' } }, maps([]), []).graph.nodes.find(n => n.id === 'ask')!.config.template).toBe('order_confirmed')
    const call = getWorkflowTemplate('showcase-call')!.file
    expect(applyChoices(call, { 'agent:showcase-offer': { create: true }, 'workflow:showcase-callback': { leave: true } }, maps([]), [], new Set(['showcase-offer'])).unresolved).toEqual([])
    expect(applyChoices(call, { 'agent:showcase-offer': { create: true }, 'workflow:showcase-callback': { leave: true } }, maps([]), [], new Set()).unresolved).toHaveLength(1)
    // The template's builders come along, every member still a node of the draft.
    const set = applyChoices(call, { 'workflow:showcase-callback': { leave: true } }, maps(['showcase-offer']), []).graph
    expect(set.groups?.map(g => g.id)).toEqual(call.workflow.graph.groups!.map(g => g.id))
    expect(set.groups!.every(g => g.nodes.every(id => set.nodes.some(n => n.id === id)))).toBe(true)
  })
})

describe('createFromTemplate', () => {
  it('404s an unknown template', async () => {
    await expect(createFromTemplate({ key: 'nope' }, actor)).rejects.toMatchObject({ status: 404 })
  })

  it('creates nothing while a requirement is open (422), not even the agents asked for', async () => {
    installation([])
    const err = await createFromTemplate({ key: 'support-triage', choices: { 'agent:callback-booking': { create: true } } }, actor).catch(e => e)
    expect(err).toBeInstanceOf(TemplateUnresolved)
    expect(err.status).toBe(422)
    expect(err.unresolved.map((r: { name: string }) => r.name)).toEqual(['customer-support', 'shopping-assistant'])
    expect(h.createSkill).not.toHaveBeenCalled()
    expect(h.insert).not.toHaveBeenCalled()
  })

  it('auto-matches what exists and saves the draft with ids, naming the file and the template', async () => {
    installation(['lead-qualifier', 'callback-booking'])
    const out = await createFromTemplate({ key: 'lead-qualification-team', name: 'My team' }, actor)
    const [input, who, event] = h.insert.mock.calls[0]
    expect(input.name).toBe('My team')
    expect(input).not.toHaveProperty('audience')
    expect(input.graph.nodes.find((n: { type: string }) => n.type === 'trigger.manual').config.inputs.map((i: { name: string }) => i.name)).toEqual(['business_name', 'phone'])
    expect(input.graph.nodes.find((n: { type: string }) => n.type === 'agent_handover').config.agents).toEqual(['lead-qualifier', 'callback-booking'])
    expect(who).toBe(actor)
    expect(event).toEqual({ template: 'lead-qualification-team' })
    expect(out.unconfigured).toEqual([])
    expect(out.validation.errors).toEqual([])
  })

  it('creates an agent from its library entry, then uses its id', async () => {
    installation([])
    expect(libraryAgentSlugs()).toContain('showcase-offer')
    // The parked shopper agents have no library entry: those can only be picked.
    expect(libraryAgentSlugs()).not.toContain('customer-support')
    await createFromTemplate({ key: 'showcase-call', choices: { 'agent:showcase-offer': { create: true }, 'workflow:showcase-callback': { leave: true } } }, actor)
    const arg = h.createSkill.mock.calls[0][0]
    expect(arg).toMatchObject({ tenantId: null, program: 'program-lead', actor })
    expect(arg.content).toContain('name: showcase-offer')
    expect(h.insert.mock.calls[0][0].graph.nodes.find((n: { id: string }) => n.id === 'agent_call').config.skillId).toBe('created-1')
  })

  it('keeps the trigger inputs and the call parameters of the Showcase call, and passes no audience', async () => {
    installation(['showcase-offer'])
    await createFromTemplate({ key: 'showcase-call', choices: { 'workflow:showcase-callback': { leave: true } } }, actor)
    const [input] = h.insert.mock.calls[0]
    expect(input).not.toHaveProperty('audience')
    expect(input.name).toBe('Showcase reach on call')
    const nodes = input.graph.nodes as { id: string; type: string; config: Record<string, any> }[]
    expect(nodes.find(n => n.type === 'trigger.manual')!.config.inputs).toHaveLength(18)
    expect(nodes.find(n => n.id === 'call')!.config).toMatchObject({ to: '{{input.phone}}', callbackWorkflowId: '' })
    // No workflow for who calls back is no setup that is missing: the call works without one.
    expect(nodes.filter(n => /needs setup/.test(String((n as { label?: string }).label)))).toEqual([])
    expect(nodes.find(n => n.id === 'agent_call')!.config).toMatchObject({ skillId: 'id-showcase-offer' })
  })

  it('a left requirement still creates the draft, with its step marked', async () => {
    installation(['callback-booking', 'shopping-assistant'])
    const out = await createFromTemplate({ key: 'support-triage', choices: { 'agent:customer-support': { leave: true } } }, actor)
    expect(out.unconfigured.some(u => u.name === 'customer-support')).toBe(true)
    const nodes = h.insert.mock.calls[0][0].graph.nodes as { id: string; label?: string; config: Record<string, unknown> }[]
    expect(nodes.find(n => n.id === 'agent_customer_support')!.label).toMatch(/\(needs setup\)$/)
    expect(nodes.find(n => n.id === 'agent_customer_support')!.config.skillId).toBe('')
  })
})
