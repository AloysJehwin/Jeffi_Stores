// @vitest-environment node
import { describe, it, expect, vi } from 'vitest'

vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: vi.fn(async () => ({ rows: [] })) }) }))
vi.mock('@controller/lib/outreach/agent/skill/store', () => ({ getAgent: vi.fn(), createSkill: vi.fn() }))
vi.mock('@controller/lib/outreach/agent/jobs', () => ({ contactProgram: (a: string) => a }))

import { TEMPLATE_FILES, WORKFLOW_TEMPLATES, detectRequirements, type TemplateFile } from '@controller/lib/outreach/workflows/templates'
import { fromPortable, EXPORT_FORMAT, EXPORT_VERSION, type RefMaps } from '@controller/lib/outreach/workflows/portable'
import { applyChoices, NEEDS_SETUP } from '@controller/lib/outreach/workflows/template-setup'
import { defaultChoices, matchRequirements, reqKey, unresolvedItems } from '@controller/lib/outreach/workflows/template-match'
import { validateGraph } from '@controller/lib/outreach/workflows/validate'
import { NON_UTILITY_WA_SLUGS } from '@jeffi/api-contracts/src/wa-utility'

// WP4.3: every sample is a jeffi-workflow export file with a category and the requirements its graph really has, and
// installs through the setup step with nothing unresolved once those requirements exist.

const TOOLS = ['sendReviewLink', 'confirmCodOrder', 'sendWhatsAppTemplate']

/** An installation that has everything the file asks for. */
function installationFor(file: TemplateFile): { maps: RefMaps; secrets: string[]; sources: Parameters<typeof matchRequirements>[1] } {
  const reqs = file.template.requirements
  const maps: RefMaps = { agentSlugById: new Map(), agentIdBySlug: new Map(), listNameById: new Map(), listIdByName: new Map(), workflowSlugById: new Map(), workflowIdBySlug: new Map() }
  const agents = reqs.filter(r => r.kind === 'agent').map(r => ({ id: `id-${r.name}`, slug: r.name, title: r.name }))
  for (const a of agents) {
    maps.agentIdBySlug.set(a.slug, a.id)
    maps.agentSlugById.set(a.id, a.slug)
  }
  const lists = reqs.filter(r => r.kind === 'list').map(r => ({ id: `list-${r.name}`, name: r.name }))
  for (const l of lists) {
    maps.listIdByName.set(l.name, l.id)
    maps.listNameById.set(l.id, l.name)
  }
  const workflows = reqs.filter(r => r.kind === 'workflow').map(r => ({ id: `wf-${r.name}`, name: r.name }))
  for (const w of workflows) {
    maps.workflowIdBySlug.set(w.name, w.id)
    maps.workflowSlugById.set(w.id, w.name)
  }
  const secrets = reqs.filter(r => r.kind === 'secret').map(r => r.name)
  const sources = {
    agents,
    lists,
    workflows,
    whatsappTemplates: reqs.filter(r => r.kind === 'whatsapp_template').map(r => ({ slug: r.name, name: r.name })),
    smsTemplates: reqs.filter(r => r.kind === 'sms_template').map(r => ({ slug: r.name, name: r.name })),
    secrets,
    libraryAgents: [],
  }
  return { maps, secrets, sources }
}

describe('template export files', () => {
  it('ships the fourteen samples as jeffi-workflow v1 files with unique ids', () => {
    expect(TEMPLATE_FILES).toHaveLength(33)
    expect(new Set(TEMPLATE_FILES.map(f => f.template.id)).size).toBe(33)
    expect(WORKFLOW_TEMPLATES.map(t => t.key)).toEqual(TEMPLATE_FILES.map(f => f.template.id))
    for (const f of TEMPLATE_FILES) {
      expect(f.format).toBe(EXPORT_FORMAT)
      expect(f.v).toBe(EXPORT_VERSION)
      expect(f.template.name).toBe(f.workflow.name)
      expect(f.workflow).not.toHaveProperty('audience')
      expect(f.template.description.length).toBeGreaterThan(10)
    }
  })

  it.each(TEMPLATE_FILES.map(f => [f.template.id, f] as const))('%s has a category and parses with fromPortable', (_id, f) => {
    expect(f.template.category).toMatch(/^[A-Z][A-Za-z ]+$/)
    const { maps } = installationFor(f)
    const out = fromPortable(f.workflow.graph, maps)
    expect(out.unresolved).toEqual([])
    expect(out.graph.nodes).toHaveLength(f.workflow.graph.nodes.length)
  })

  it.each(TEMPLATE_FILES.map(f => [f.template.id, f] as const))('%s lists exactly the requirements its graph has', (_id, f) => {
    const found = detectRequirements(f.workflow.graph)
    expect(f.template.requirements).toEqual(found)
    const by = (kind: string) => found.filter(r => r.kind === kind).map(r => r.name).sort()
    expect(f.requires.agents).toEqual(by('agent'))
    expect(f.requires.lists).toEqual(by('list'))
    expect(f.requires.workflows).toEqual(by('workflow'))
    expect(f.requires.secrets).toEqual(by('secret'))
    expect(f.requires.templates).toEqual([...by('whatsapp_template'), ...by('sms_template')].sort())
  })

  it.each(TEMPLATE_FILES.map(f => [f.template.id, f] as const))('%s installs through the setup with nothing unresolved when its requirements exist', (_id, f) => {
    const { maps, secrets, sources } = installationFor(f)
    const items = matchRequirements(f.template.requirements, sources)
    expect(items.every(i => i.matched)).toBe(true)
    const choices = defaultChoices(items)
    expect(unresolvedItems(items, choices)).toEqual([])
    const applied = applyChoices(f, choices, maps, secrets)
    expect(applied.unresolved).toEqual([])
    expect(applied.unconfigured).toEqual([])
    const resolved = fromPortable(applied.graph, maps)
    expect(resolved.unresolved).toEqual([])
    expect(validateGraph(resolved.graph, { toolNames: TOOLS }).errors).toEqual([])
  })

  it('leaves nothing to resolve once every missing requirement is explicitly left, and marks the steps', () => {
    const f = TEMPLATE_FILES.find(x => x.template.id === 'support-triage')!
    const empty: RefMaps = { agentSlugById: new Map(), agentIdBySlug: new Map(), listNameById: new Map(), listIdByName: new Map(), workflowSlugById: new Map(), workflowIdBySlug: new Map() }
    const open = applyChoices(f, {}, empty, [])
    expect(open.unresolved.map(reqKey)).toEqual(f.template.requirements.map(reqKey))
    const choices = Object.fromEntries(f.template.requirements.map(r => [reqKey(r), { leave: true }]))
    const left = applyChoices(f, choices, empty, [])
    expect(left.unresolved).toEqual([])
    expect(left.unconfigured.length).toBeGreaterThan(0)
    const marked = left.graph.nodes.filter(n => n.label?.endsWith(NEEDS_SETUP))
    expect(marked.map(n => n.id)).toEqual(expect.arrayContaining(['route', 'agent_customer_support']))
    expect(left.graph.nodes.find(n => n.id === 'route')!.config.agents).toEqual([])
  })
})

describe('the samples on WhatsApp', () => {
  it('send no marketing or OTP template', () => {
    const sent = TEMPLATE_FILES.flatMap(f => f.workflow.graph.nodes.flatMap(n => {
      const slug = n.type === 'whatsapp.template' ? n.config.template : n.type === 'message.send' ? n.config.waTemplate : null
      const cart = n.type === 'store.checkout_link' && n.config.via !== 'sms'
      return cart ? [`${f.template.id}: cart/abandoned`] : slug && NON_UTILITY_WA_SLUGS.includes(String(slug)) ? [`${f.template.id}: ${slug}`] : []
    }))
    expect(sent).toEqual([])
  })
})

describe('detectRequirements', () => {
  const pos = { x: 0, y: 0 }
  it('reads agents, lists, templates, sub-workflows and secret names from the node fields', () => {
    const graph = {
      nodes: [
        { id: 't', type: 'trigger.list', config: { listId: 'May leads' }, position: pos },
        { id: 'a', type: 'ai.agent', config: { skillId: 'lead-qualifier' }, position: pos },
        { id: 'w', type: 'whatsapp.template', config: { template: 'lead/welcome', variables: {} }, position: pos },
        { id: 'q', type: 'whatsapp.ask', config: { template: 'details_needed' }, position: pos },
        { id: 's', type: 'sms.template', config: { template: 'otp_sms' }, position: pos },
        { id: 'f', type: 'flow.subworkflow', config: { workflowId: 'error-handler' }, position: pos },
        { id: 'h', type: 'http.request', config: { url: 'https://x.test', headers: '{"authorization": "Bearer {{secrets.CRM_TOKEN}}"}' }, position: pos },
      ],
      edges: [],
    }
    expect(detectRequirements(graph as any).map(reqKey)).toEqual(['agent:lead-qualifier', 'list:May leads', 'whatsapp_template:lead/welcome', 'sms_template:otp_sms', 'workflow:error-handler', 'secret:CRM_TOKEN'])
  })

  it('a bare lead template the outreach tool fills is nothing to install', () => {
    const graph = { nodes: [{ id: 'q', type: 'whatsapp.ask', config: { template: 'details_needed' }, position: pos }], edges: [] }
    expect(detectRequirements(graph as any)).toEqual([])
  })
})
