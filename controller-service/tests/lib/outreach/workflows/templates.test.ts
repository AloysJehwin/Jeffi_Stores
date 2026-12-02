import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { getWorkflowTemplate, listWorkflowTemplates, WORKFLOW_TEMPLATES } from '@controller/lib/outreach/workflows/templates'
import { validateGraph } from '@controller/lib/outreach/workflows/validate'
import { graphAgentIds, triggerNode } from '@controller/lib/outreach/workflows/graph'

const TOOLS = ['sendReviewLink', 'confirmCodOrder', 'sendWhatsAppTemplate']
const AGENTS = {
  'customer-support': 'id-support', 'shopping-assistant': 'id-shop', 'callback-booking': 'id-callback', 'lead-qualifier': 'id-qualifier',
  'owner-trial-conversion': 'id-trial', 'owner-wallet-topup': 'id-wallet', 'owner-kyb-followup': 'id-kyb', 'owner-onboarding-coach': 'id-coach', 'owner-whatsapp-link-helper': 'id-wa',
}

describe('builtin workflow templates', () => {
  it('ships the fourteen graphs', () => {
    expect(WORKFLOW_TEMPLATES.map(t => t.key)).toEqual([
      'showcase-whatsapp', 'showcase-call', 'review-after-delivery', 'cod-confirm', 'support-triage', 'lead-qualification-team', 'feedback-pulse', 'order-help-desk', 'hot-lead-routing',
      'owner-trial-ending', 'owner-wallet-low', 'owner-kyb-rejected', 'owner-setup-stalled', 'owner-whatsapp-unlinked',
    ])
    expect(listWorkflowTemplates()).toHaveLength(14)
    expect(getWorkflowTemplate('nope')).toBeNull()
  })

  it.each(WORKFLOW_TEMPLATES.map(t => [t.key, t] as const))('%s validates once its agent is chosen', (_key, t) => {
    const graph = t.build({ showcaseAgentId: '7d2a0a58-1111-4222-8333-444455556666', agents: AGENTS })
    const v = validateGraph(graph, { toolNames: TOOLS })
    expect(v.errors).toEqual([])
    expect(triggerNode(graph)?.type).toBe(t.trigger)
  })

  it('references the showcase agent by the id passed in, never a hard-coded one', () => {
    const wa = getWorkflowTemplate('showcase-whatsapp')!.build({ showcaseAgentId: 'agent-1' })
    expect(graphAgentIds(wa)).toEqual(['agent-1'])
    const call = getWorkflowTemplate('showcase-call')!.build({ showcaseAgentId: 'agent-2' })
    expect(graphAgentIds(call)).toEqual(['agent-2'])
  })

  it('asks for an agent when the store has none', () => {
    const v = validateGraph(getWorkflowTemplate('showcase-whatsapp')!.build({ showcaseAgentId: '' }))
    expect(v.errors.map(x => x.field)).toContain('skillId')
  })

  it('store-event templates need no agent and are for shoppers', () => {
    for (const key of ['review-after-delivery', 'cod-confirm']) {
      const t = getWorkflowTemplate(key)!
      expect(t.audience).toBe('shopper')
      expect(graphAgentIds(t.build({ showcaseAgentId: '' }))).toEqual([])
    }
  })

  it('builds a fresh graph each time', () => {
    const t = getWorkflowTemplate('cod-confirm')!
    expect(t.build({ showcaseAgentId: '' })).not.toBe(t.build({ showcaseAgentId: '' }))
  })
})

describe('the templates that show the newer nodes together', () => {
  const build = (key: string, agents?: Record<string, string>) => getWorkflowTemplate(key)!.build({ showcaseAgentId: '', agents })
  const types = (key: string, agents?: Record<string, string>) => new Set(build(key, agents).nodes.map(n => n.type))

  it('Support triage: reply, mood, a supervisor over the support agents, and a person approving refunds', () => {
    const t = types('support-triage', AGENTS)
    for (const x of ['wait.reply', 'ai.sentiment', 'agent.router', 'human.approval', 'ai.agent', 'notify.staff']) expect(t.has(x), x).toBe(true)
    const g = build('support-triage', AGENTS)
    const router = g.nodes.find(n => n.type === 'agent.router')!
    expect(router.config.agents).toEqual(['customer-support', 'shopping-assistant', 'callback-booking'])
    // The agent nodes by id, and the router's list by slug: activation checks both.
    expect(graphAgentIds(g).sort()).toEqual(['callback-booking', 'customer-support', 'id-callback', 'id-shop', 'id-support', 'shopping-assistant'])
    // The refund goes to a person before the support agent takes it.
    expect(g.edges).toContainEqual(expect.objectContaining({ from: 'route', fromPort: 'customer-support', to: 'refund' }))
    expect(g.edges).toContainEqual(expect.objectContaining({ from: 'refund', fromPort: 'approved', to: 'agent_customer_support' }))
  })

  it('Lead qualification team: a qualifier and a callback booker at once, summarised for the team', () => {
    const g = build('lead-qualification-team', AGENTS)
    expect(g.nodes.find(n => n.type === 'agent.team')!.config.agents).toEqual(['lead-qualifier', 'callback-booking'])
    for (const x of ['ai.summarize', 'notify.staff', 'contact.note', 'contact.tag']) expect(types('lead-qualification-team', AGENTS).has(x), x).toBe(true)
  })

  it('Feedback pulse: wait until a time, split A/B, buttons for one side', () => {
    for (const x of ['flow.wait_until', 'flow.split', 'whatsapp.buttons', 'ai.sentiment']) expect(types('feedback-pulse').has(x), x).toBe(true)
  })

  it('leaves out an agent the store does not have, and still builds', () => {
    const some = { 'customer-support': 'id-support' }
    const g = build('support-triage', some)
    expect(g.nodes.find(n => n.type === 'agent.router')!.config.agents).toEqual(['customer-support'])
    expect(g.nodes.filter(n => n.type === 'ai.agent')).toHaveLength(1)
    expect(validateGraph(g, { toolNames: TOOLS }).errors).toEqual([])
    const team = build('lead-qualification-team', { 'lead-qualifier': 'id-qualifier' })
    expect(team.nodes.find(n => n.type === 'agent.team')!.config.agents).toEqual(['lead-qualifier'])
  })

  it.each(['support-triage', 'lead-qualification-team'])('%s with no agents at all builds, and only asks for the agents', key => {
    for (const agents of [undefined, {}]) {
      const g = build(key, agents)
      expect(g.nodes.length).toBeGreaterThan(3)
      const fields = validateGraph(g, { toolNames: TOOLS }).errors.filter(e => e.field).map(e => e.field)
      expect(new Set(fields)).toEqual(new Set(['agents']))
    }
  })
})

describe('every agent a template uses is a stock agent', () => {
  // The slugs the stock agents are seeded with, read from the source so a rename shows up here.
  const SKILL_DIR = join(__dirname, '../../../../src/lib/outreach/agent/skill')
  // Shopper templates stay until the admin panel takes them, with their agents parked in shopper-library.ts.
  const SKILL_FILES = ['builtin.ts', 'library.ts', 'lead-agents.ts', 'owner-library.ts', 'shopper-library.ts']
  const STOCK = new Set(SKILL_FILES.flatMap(f => [...readFileSync(join(SKILL_DIR, f), 'utf8').matchAll(/slug: '([a-z0-9-]+)'/g)].map(m => m[1])))

  it('asks only for slugs that exist, whatever the template', () => {
    expect(STOCK.has('lead-qualifier')).toBe(true)
    expect(STOCK.has('lead-researcher')).toBe(false)
    for (const t of WORKFLOW_TEMPLATES) {
      const asked: string[] = []
      const agents = new Proxy({} as Record<string, string>, {
        get(_o, slug) {
          if (typeof slug === 'string') asked.push(slug)
          return typeof slug === 'string' ? `id-${slug}` : undefined
        },
      })
      const graph = t.build({ showcaseAgentId: 'showcase-id', agents })
      for (const slug of new Set(asked)) expect(STOCK.has(slug), `${t.key} uses ${slug}`).toBe(true)
      for (const n of graph.nodes) {
        if (n.type === 'agent.router' || n.type === 'agent.team') for (const a of n.config.agents as string[]) expect(STOCK.has(a), `${t.key}: ${n.id} lists ${a}`).toBe(true)
      }
    }
  })
})

describe('the starter templates for the second wave of nodes', () => {
  const build = (key: string, agents?: Record<string, string>) => getWorkflowTemplate(key)!.build({ showcaseAgentId: '', agents })
  const types = (g: ReturnType<typeof build>) => new Set(g.nodes.map(n => n.type))
  const exits = (g: ReturnType<typeof build>, from: string) => g.edges.filter(e => e.from === from).map(e => `${e.fromPort}>${e.to}`).sort()

  it('Order help desk: reply or closed, moderate, answer, and a ticket plus a task when unsure', () => {
    const t = getWorkflowTemplate('order-help-desk')!
    expect(t).toMatchObject({ audience: 'shopper', trigger: 'trigger.manual' })
    const g = build('order-help-desk')
    for (const x of ['wait.any', 'ai.moderate', 'ai.answer', 'whatsapp.text', 'support.ticket', 'human.task', 'notify.staff']) expect(types(g).has(x), x).toBe(true)
    expect(g.nodes.find(n => n.type === 'wait.any')!.config).toMatchObject({ events: ['whatsapp.reply', 'custom'], name: 'helpdesk.closed' })
    expect(exits(g, 'wait')).toEqual(['custom>closed', 'timeout>silent', 'whatsapp.reply>check'])
    expect(exits(g, 'check')).toEqual(['abusive>abuse', 'safe>answer', 'spam>spam'])
    expect(exits(g, 'answer')).toEqual(['answered>reply', 'unsure>ticket'])
    expect(exits(g, 'ticket')).toEqual(['error>task', 'ok>task'])
    expect(exits(g, 'task')).toEqual(['done>resolved', 'timeout>stale'])
    expect(graphAgentIds(g)).toEqual([])
  })

  it('Hot lead routing: score, then a call, a WhatsApp template or a tag by band', () => {
    const t = getWorkflowTemplate('hot-lead-routing')!
    expect(t).toMatchObject({ audience: 'lead', trigger: 'trigger.manual' })
    const g = build('hot-lead-routing', AGENTS)
    for (const x of ['ai.score', 'call.place', 'whatsapp.template', 'contact.tag']) expect(types(g).has(x), x).toBe(true)
    expect(exits(g, 'score')).toEqual(['cold>tag', 'error>unscored', 'hot>call', 'warm>intro'])
    expect(g.nodes.find(n => n.type === 'call.place')!.config.skillId).toBe('id-qualifier')
    expect(graphAgentIds(g)).toEqual(['id-qualifier'])
    expect(g.nodes.find(n => n.type === 'contact.tag')!.config).toMatchObject({ tags: ['cold'], mode: 'add' })
  })

  it('Hot lead routing asks for the qualifier when the store has none', () => {
    const v = validateGraph(build('hot-lead-routing'), { toolNames: TOOLS })
    expect(v.errors.map(e => e.field)).toEqual(['skillId'])
  })

  it('Order help desk validates with no setup at all', () => {
    expect(validateGraph(build('order-help-desk'), { toolNames: TOOLS }).errors).toEqual([])
  })
})
