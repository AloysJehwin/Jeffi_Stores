import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { getWorkflowTemplate, listWorkflowTemplates, WORKFLOW_TEMPLATES } from '@controller/lib/outreach/workflows/templates'
import { READY_FLAGS } from '@controller/lib/outreach/flags'
import { LANGUAGES } from '@controller/lib/outreach/types'
import { validateGraph } from '@controller/lib/outreach/workflows/validate'
import { graphAgentIds, triggerNode } from '@controller/lib/outreach/workflows/graph'
import { subjectInput, workflowInputs } from '@controller/lib/outreach/workflows/inputs'
import { renderTemplateAsync } from '@controller/lib/outreach/workflows/template'

const TOOLS = ['sendReviewLink', 'confirmCodOrder', 'sendWhatsAppTemplate']
const AGENTS = {
  'customer-support': 'id-support', 'shopping-assistant': 'id-shop', 'callback-booking': 'id-callback', 'lead-qualifier': 'id-qualifier',
  'owner-trial-conversion': 'id-trial', 'owner-wallet-topup': 'id-wallet', 'owner-kyb-followup': 'id-kyb', 'owner-onboarding-coach': 'id-coach', 'owner-whatsapp-link-helper': 'id-wa',
  'abandoned-checkout': 'id-cart', 'win-back': 'id-winback', 'owner-store-reactivation': 'id-reactivate',
}

describe('builtin workflow templates', () => {
  it('ships the thirty-three graphs', () => {
    expect(WORKFLOW_TEMPLATES.map(t => t.key)).toEqual([
      'showcase-whatsapp', 'showcase-call', 'review-after-delivery', 'cod-confirm', 'support-triage', 'lead-qualification-team', 'feedback-pulse', 'order-help-desk', 'hot-lead-routing',
      'owner-trial-ending', 'owner-wallet-low', 'owner-kyb-rejected', 'owner-setup-stalled', 'owner-whatsapp-unlinked',
      'abandoned-checkout-recovery', 'payment-failed-recovery', 'lead-nurture-drip', 'demo-booking-reminders', 'nps-survey', 'website-lead-capture', 'customer-reactivation', 'invoice-payment-reminders',
      'new-store-welcome-series', 'kyb-pending-chaser', 'store-inactive-winback', 'incident-escalation', 'workflow-failure-alerts', 'daily-ops-digest', 'new-signup-crm-sync', 'support-sla-escalation',
      'showcase-callback', 'inbound-call-router', 'showcase-short-calls',
    ])
    expect(listWorkflowTemplates()).toHaveLength(33)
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

  it('store-event templates need no agent', () => {
    for (const key of ['review-after-delivery', 'cod-confirm']) {
      const t = getWorkflowTemplate(key)!
      expect(graphAgentIds(t.build({ showcaseAgentId: '' }))).toEqual([])
    }
  })

  it('builds a fresh graph each time', () => {
    const t = getWorkflowTemplate('cod-confirm')!
    expect(t.build({ showcaseAgentId: '' })).not.toBe(t.build({ showcaseAgentId: '' }))
  })
})

describe('the Showcase site builder in the templates', () => {
  const STEPS: [string, string][] = [['site', 'create'], ['advanced', 'copy'], ['advanced', 'pictures'], ['advanced', 'compose'], ['advanced', 'qa']]
  type N = { type: string; config: Record<string, any> }
  const isStep = (n: N, [resource, operation]: [string, string]) => n.type === 'showcase' && n.config.resource === resource && n.config.operation === operation
  const KEYS = ['showcase-call', 'showcase-short-calls', 'showcase-whatsapp']
  const W = 224
  const H = (ports: number) => 64 + ports * 20

  it.each(KEYS)('%s holds the five steps in one builder, in order, with no old build node', key => {
    const g = getWorkflowTemplate(key)!.build({ showcaseAgentId: 'agent-1' })
    expect(g.nodes.some(n => n.type === 'showcase.build'), 'old node').toBe(false)
    // site/create is also used elsewhere (the agent's startPreview tool), so the first step is the one in the builder box
    const inBox = new Set(g.groups?.find(x => x.label === 'Showcase site')?.nodes)
    const steps = STEPS.map(t => g.nodes.find(n => inBox.has(n.id) && isStep(n, t)))
    expect(steps.every(Boolean), 'every step is there').toBe(true)
    const box = g.groups?.find(x => x.label === 'Showcase site')
    expect(box?.nodes).toEqual(steps.map(n => n!.id))
    for (let i = 1; i < steps.length; i++) expect(g.edges).toContainEqual(expect.objectContaining({ from: steps[i - 1]!.id, fromPort: 'out', to: steps[i]!.id }))
    for (const n of steps) expect(g.edges.some(e => e.from === n!.id && e.fromPort === 'error'), `${n!.id} error exit`).toBe(true)
    expect(validateGraph(g, { toolNames: TOOLS }).errors).toEqual([])
  })

  it.each(KEYS)('%s: every node is connected and no builder box covers a node outside it', key => {
    const g = getWorkflowTemplate(key)!.build({ showcaseAgentId: 'agent-1' })
    const linked = new Set(g.edges.flatMap(e => [e.from, e.to]))
    expect(g.nodes.filter(n => !linked.has(n.id)).map(n => n.id)).toEqual([])
    const sub = (id: string) => g.edges.some(e => e.from === id && e.kind && e.kind !== 'main')
    const used = (id: string) => new Set(g.edges.filter(e => e.from === id).map(e => e.fromPort)).size
    const rect = (n: (typeof g.nodes)[number]) => ({ x: n.position.x, y: n.position.y, w: sub(n.id) ? 168 : W, h: sub(n.id) ? 56 : H(used(n.id)) + (n.type.startsWith('call.') || n.type === 'phone_call' || n.type === 'call_flow' ? 20 : 0) })
    for (const grp of g.groups ?? []) {
      const rs = g.nodes.filter(n => grp.nodes.includes(n.id)).map(rect)
      const box = { x0: Math.min(...rs.map(r => r.x)) - 16, y0: Math.min(...rs.map(r => r.y)) - 48, x1: Math.max(...rs.map(r => r.x + r.w)) + 16, y1: Math.max(...rs.map(r => r.y + r.h)) + 16 }
      for (const n of g.nodes.filter(m => !grp.nodes.includes(m.id))) {
        const r = rect(n)
        const hit = r.x < box.x1 && box.x0 < r.x + r.w && r.y < box.y1 && box.y0 < r.y + r.h
        expect(hit, `${n.id} sits in the box "${grp.label}"`).toBe(false)
      }
    }
  })

  it.each(KEYS)('%s: no two nodes overlap', key => {
    const g = getWorkflowTemplate(key)!.build({ showcaseAgentId: 'agent-1' })
    const sub = (id: string) => g.edges.some(e => e.from === id && e.kind && e.kind !== 'main')
    const used = (id: string) => new Set(g.edges.filter(e => e.from === id).map(e => e.fromPort)).size
    const rs = g.nodes.map(n => ({ id: n.id, x: n.position.x, y: n.position.y, w: sub(n.id) ? 168 : W, h: sub(n.id) ? 56 : H(used(n.id)) + (n.type.startsWith('call.') || n.type === 'phone_call' || n.type === 'call_flow' ? 20 : 0) }))
    for (let i = 0; i < rs.length; i++) for (let j = i + 1; j < rs.length; j++) {
      const a = rs[i], b = rs[j]
      expect(a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h, `${a.id} overlaps ${b.id}`).toBe(false)
    }
  })

  it('the first step takes the leads the old build took, and the last one feeds what followed it', () => {
    const g = getWorkflowTemplate('showcase-call')!.build({ showcaseAgentId: 'agent-1' })
    // An interested lead gets the link first: nothing that takes time stands before it.
    expect(g.edges).toContainEqual(expect.objectContaining({ from: 'call_result', fromPort: 'interested', to: 'link_now' }))
    expect(g.nodes.find(n => n.id === 'link_now')!.config.options).toMatchObject({ sendPreviewLink: true, writeCopy: false, findPictures: false, startDesign: false })
    for (const fromPort of ['out', 'error']) expect(g.edges).toContainEqual(expect.objectContaining({ from: 'link_now', fromPort, to: 'site_facts' }))
    expect(g.edges).toContainEqual(expect.objectContaining({ from: 'site_qa', fromPort: 'out', to: 'went_live' }))
    // A site made live when they rang back needs no preview either.
    expect(g.nodes.find(n => n.id === 'went_live')!.config).toMatchObject({
      conditions: ['call', 'back'].map(n => ({ left: `{{nodes.${n}.outcome}}`, op: 'equals', right: 'published' })),
      combinator: 'or',
    })
    expect(g.nodes.find(n => n.id === 'site_compose')!.config).toMatchObject({ timeoutMinutes: 45 })
  })

  it('after the preview, asks on WhatsApp for what the site still needs, and every way that wait ends goes on', () => {
    const g = getWorkflowTemplate('showcase-call')!.build({ showcaseAgentId: 'agent-1' })
    const to = (from: string, fromPort: string) => g.edges.filter(e => e.from === from && e.fromPort === fromPort).map(e => e.to)
    expect(to('preview', 'out')).toEqual(['ask_check'])
    expect(to('ask_need', 'true')).toEqual(['ask_missing'])
    expect(to('ask_need', 'false')).toEqual(['watch'])
    expect(g.nodes.find(n => n.id === 'ask_missing')).toMatchObject({ type: 'whatsapp.ask', config: { template: 'details_needed', templateAsks: true, answerType: 'free' } })
    expect(to('ask_missing', 'answered')).toEqual(['ask_apply'])
    expect(to('ask_missing', 'no_answer')).toEqual(['watch'])
    expect(to('ask_missing', 'failed')).toEqual(['ask_alert'])
    expect(g.nodes.find(n => n.id === to('ask_missing', 'stopped')[0])).toMatchObject({ type: 'end', config: { outcome: 'opted_out' } })
    // The answer is read for details, never run as a change to the page.
    expect(g.nodes.find(n => n.id === 'ask_apply')).toMatchObject({ type: 'showcase', config: { resource: 'site', operation: 'details', text: '{{nodes.ask_missing.answer}}' } })
    expect(g.nodes.filter(n => n.config?.operation === 'update' && JSON.stringify(n.config).includes('ask_missing'))).toEqual([])
    expect(to('ask_apply', 'saved')).toEqual(['ask_tell'])
    expect(to('ask_tell', 'out')).toEqual(['watch'])
    // A no ends the run as not interested: the team hears of it, and no wait, call or message follows.
    expect(to('ask_apply', 'no')).toEqual(['ask_no'])
    expect(g.nodes.find(n => n.id === 'ask_no')).toMatchObject({ type: 'team', config: { operation: 'notify_staff', message: '{{nodes.ask_missing.answer}}' } })
    for (const port of ['out', 'error']) expect(to('ask_no', port)).toEqual(['ask_declined'])
    expect(g.nodes.find(n => n.id === 'ask_declined')).toMatchObject({ type: 'end', config: { outcome: 'not_interested' } })
    expect(g.edges.filter(e => e.from === 'ask_declined')).toEqual([])
    // Anything else (a question, a voice note, a picture) is the team's: the existing replied way, without an automatic call.
    for (const port of ['other', 'error']) expect(to('ask_apply', port)).toEqual(['ask_other'])
    expect(g.nodes.find(n => n.id === 'ask_other')!.config).toMatchObject({ operation: 'notify_staff', message: '{{nodes.ask_missing.answer}}{{nodes.ask_apply.note}}' })
    for (const port of ['out', 'error']) expect(to('ask_other', port)).toEqual(['in_chat'])
    expect(g.nodes.find(n => n.id === 'in_chat')).toMatchObject({ type: 'end', config: { outcome: 'replied' } })
    for (const id of ['ask_check', 'ask_apply', 'ask_tell', 'ask_alert', 'ask_no', 'ask_other']) expect(g.edges.some(e => e.from === id && e.fromPort === 'error'), id).toBe(true)
  })

  it('a preview that does not go out is tried again 10 minutes later, in calling hours, before the team hears of it', async () => {
    const g = getWorkflowTemplate('showcase-call')!.build({ showcaseAgentId: 'agent-1' })
    const to = (from: string, fromPort: string) => g.edges.filter(e => e.from === from && e.fromPort === fromPort).map(e => e.to)
    expect(to('preview', 'error')).toEqual(['preview_wait'])
    expect(g.nodes.find(n => n.id === 'preview_wait')!.config).toEqual({ resume: 'interval', amount: 10, unit: 'minutes', callingHoursOnly: true })
    expect(to('preview_wait', 'out')).toEqual(['preview_again'])
    // The same step again: a preview that did go out the first time says alreadySent, so nothing is sent twice.
    const step = (id: string) => g.nodes.find(n => n.id === id)!
    expect(step('preview_again').config).toEqual(step('preview').config)
    // Each try is retried twice more (after 2 and 4 minutes) before its error exit: about 20 minutes in all.
    expect(step('preview_again').settings).toEqual(step('preview').settings)
    expect(step('preview').settings).toMatchObject({ retry: { maxAttempts: 3, delaySeconds: 120 }, onError: 'errorOutput' })
    expect(to('preview_again', 'out')).toEqual(to('preview', 'out'))
    expect(to('preview_again', 'error')).toEqual(['send_alert'])
    const message = g.nodes.find(n => n.id === 'send_alert')!.config.message
    expect(await renderTemplateAsync(message, { nodes: { preview: { error: 'provider_error' }, preview_again: { error: 'not_on_whatsapp' } } })).toBe('not_on_whatsapp')
  })

  it.each(KEYS)('%s: every way to a live site passes the live-link step first, which goes on to the end either way', key => {
    const g = getWorkflowTemplate(key)!.build({ showcaseAgentId: 'agent-1' })
    const step = g.nodes.find(n => n.id === 'live_link')!
    expect(step.config).toEqual({ resource: 'site', operation: 'send_link', link: 'live' })
    expect(step.settings).toMatchObject({ retry: { maxAttempts: 3, delaySeconds: 120 }, onError: 'errorOutput' })
    const ends = g.nodes.filter(n => n.type === 'end' && n.config.outcome === 'published').map(n => n.id)
    expect(ends).toHaveLength(1)
    expect(g.edges.filter(e => e.to === ends[0]).map(e => `${e.from}.${e.fromPort}`).sort()).toEqual(['live_link.error', 'live_link.out'])
    expect(g.edges.filter(e => e.to === 'live_link').length).toBeGreaterThan(0)
  })

  it('a WhatsApp of ours that does not arrive tells the team why, and the run goes on', async () => {
    const graph = (key: string) => getWorkflowTemplate(key)!.build({ showcaseAgentId: 'agent-1' })
    type G = ReturnType<typeof graph>
    const to = (g: G, from: string, fromPort: string) => g.edges.filter(e => e.from === from && e.fromPort === fromPort).map(e => e.to)
    const node = (g: G, id: string) => g.nodes.find(n => n.id === id)!
    const notify = (message: string) => ({ type: 'team', config: { operation: 'notify_staff', message: expect.stringContaining(message) }, settings: { onError: 'errorOutput' } })

    const wa = graph('showcase-whatsapp')
    expect(node(wa, 'decision').config).toMatchObject({ operation: 'wait_reply', endIfUndelivered: true })
    expect(to(wa, 'decision', 'error')).toEqual(['not_delivered'])
    expect(node(wa, 'not_delivered')).toMatchObject(notify('{{nodes.decision.error}}'))
    for (const port of ['out', 'error']) expect(to(wa, 'not_delivered', port)).toEqual(['person'])

    // The call template keeps watching after the team is told; the failure it acted on is not acted on again.
    const call = graph('showcase-call')
    expect(node(call, 'watch').config.events).toContain('message.failed')
    expect(to(call, 'watch_by', 'message.failed')).toEqual(['lost'])
    expect(node(call, 'lost')).toMatchObject(notify('{{nodes.watch.reason}}'))
    for (const port of ['out', 'error']) expect(to(call, 'lost', port)).toEqual(['watch'])
    expect(to(call, 'ask_missing', 'failed')).toEqual(['ask_alert'])

    // Short calls: a link that does not arrive within 2 minutes is told to the team; call 2 still goes ahead.
    const short = graph('showcase-short-calls')
    expect(to(short, 'send', 'out')).toEqual(['arrived'])
    expect(node(short, 'arrived').config).toEqual({ resume: 'events', events: ['message.failed'], timeoutMinutes: 2 })
    expect(to(short, 'arrived_by', 'message.failed')).toEqual(['lost'])
    expect(to(short, 'arrived_by', 'timeout')).toEqual(['settle'])
    for (const port of ['out', 'error']) expect(to(short, 'lost', port)).toEqual(['settle'])
    expect(await renderTemplateAsync(node(short, 'lost').config.message, { nodes: { arrived: { reason: 'not on WhatsApp' } } })).toBe('Why: not on WhatsApp. Call 2 still goes ahead; send the preview another way.')
  })

  it('a call cut off before an outcome is called back once after 3 minutes, or their call is taken; a second cut-off takes the slow path', async () => {
    const g = getWorkflowTemplate('showcase-call')!.build({ showcaseAgentId: 'agent-1' })
    const to = (from: string, fromPort: string) => g.edges.filter(e => e.from === from && e.fromPort === fromPort).map(e => e.to)
    const exit = (step: string, out: Record<string, unknown>) => renderTemplateAsync(g.nodes.find(n => n.id === `${step}_result`)!.config.value, { nodes: { [step]: out }, vars: {} })
    for (const step of ['call', 'back', 'nudge']) {
      expect(await exit(step, { status: 'completed', cutOff: true, output: {} }), step).toBe('cut_off')
      // What they said before the line went still decides; a call that just ended is no cut-off.
      expect(await exit(step, { status: 'completed', cutOff: true, output: { outcome: 'interested' } }), step).toBe('interested')
      expect(await exit(step, { status: 'completed', output: {} }), step).toBe('ended')
      expect(await exit(step, { status: 'busy', output: {} }), step).toBe('busy')
    }
    expect(to('call_result', 'cut_off')).toEqual(['cut_once'])
    expect(to('back_result', 'cut_off')).toEqual(['cut_once'])
    expect(to('nudge_result', 'cut_off')).toEqual(['fcut_once'])
    expect(to('cut_once', 'false')).toEqual(['cut_mark'])
    expect(to('fcut_once', 'false')).toEqual(['fcut_mark'])
    expect(to('cut_once', 'true')).toEqual(['later'])
    expect(to('fcut_once', 'true')).toEqual(['warm'])
    expect(g.nodes.find(n => n.id === 'cut_wait')!.config).toMatchObject({ resume: 'events', events: ['call.incoming'], timeoutMinutes: 3 })
    expect(to('cut_by', 'call.incoming')).toEqual(['back_cut'])
    expect(to('back_cut', 'out')).toEqual(['back'])
    expect(to('cut_by', 'timeout')).toEqual(['cut_from'])
    expect(to('cut_from', 'call')).toEqual(['count'])
    expect(to('cut_from', 'nudge')).toEqual(['nudge'])
    expect(g.nodes.find(n => n.id === 'cut_mark')!.config).toEqual({ values: { cutOff: 'true', cutFrom: 'call' } })
    expect(g.nodes.find(n => n.id === 'fcut_mark')!.config).toEqual({ values: { cutOff: 'true', cutFrom: 'nudge' } })
  })
})

describe('the templates that show the newer nodes together', () => {
  const build = (key: string, agents?: Record<string, string>) => getWorkflowTemplate(key)!.build({ showcaseAgentId: '', agents })
  const types = (key: string, agents?: Record<string, string>) => new Set(build(key, agents).nodes.map(n => n.type))

  it('Support triage: reply, mood, a supervisor over the support agents, and a person approving refunds', () => {
    const t = types('support-triage', AGENTS)
    for (const x of ['whatsapp', 'sentiment_analysis', 'text_classifier', 'team', 'agent_handover']) expect(t.has(x), x).toBe(true)
    const g = build('support-triage', AGENTS)
    const ops = g.nodes.filter(n => n.type === 'team').map(n => n.config.operation)
    expect(ops).toEqual(expect.arrayContaining(['send_for_approval', 'notify_staff']))
    expect(g.nodes.some(n => n.type === 'whatsapp' && n.config.operation === 'wait_reply')).toBe(true)
    const router = g.nodes.find(n => n.type === 'text_classifier')!
    expect(router.config.agents).toEqual(['customer-support', 'shopping-assistant', 'callback-booking'])
    // The agent nodes by id, and the router's list by slug: activation checks both.
    expect(graphAgentIds(g).sort()).toEqual(['callback-booking', 'customer-support', 'id-callback', 'id-shop', 'id-support', 'shopping-assistant'])
    // The refund goes to a person before the support agent takes it.
    expect(g.edges).toContainEqual(expect.objectContaining({ from: 'route', fromPort: 'customer-support', to: 'refund' }))
    expect(g.edges).toContainEqual(expect.objectContaining({ from: 'refund_decision', fromPort: 'approved', to: 'agent_customer_support' }))
  })

  it('Lead qualification team: a qualifier and a callback booker at once, summarised for the team', () => {
    const g = build('lead-qualification-team', AGENTS)
    expect(g.nodes.find(n => n.type === 'agent_handover')!.config).toMatchObject({ operation: 'team', agents: ['lead-qualifier', 'callback-booking'] })
    for (const x of ['summarize', 'team', 'contacts']) expect(types('lead-qualification-team', AGENTS).has(x), x).toBe(true)
    const contacts = g.nodes.filter(n => n.type === 'contacts').map(n => n.config.operation)
    expect(contacts).toEqual(expect.arrayContaining(['add_note', 'tag']))
    expect(g.nodes.some(n => n.type === 'team' && n.config.operation === 'notify_staff')).toBe(true)
  })

  it('Feedback pulse: wait until a time, split A/B, buttons for one side', () => {
    for (const x of ['flow.wait', 'flow.split', 'whatsapp', 'sentiment_analysis']) expect(types('feedback-pulse').has(x), x).toBe(true)
    const g = build('feedback-pulse')
    expect(g.nodes.find(n => n.type === 'flow.wait')!.config).toMatchObject({ resume: 'time' })
    expect(g.nodes.find(n => n.type === 'whatsapp' && n.config.operation === 'send_and_wait')!.config.buttons).toHaveLength(3)
  })

  it('leaves out an agent the store does not have, and still builds', () => {
    const some = { 'customer-support': 'id-support' }
    const g = build('support-triage', some)
    expect(g.nodes.find(n => n.type === 'text_classifier')!.config.agents).toEqual(['customer-support'])
    expect(g.nodes.filter(n => n.type === 'agent_handover' && n.config.operation === 'agent')).toHaveLength(1)
    expect(validateGraph(g, { toolNames: TOOLS }).errors).toEqual([])
    const team = build('lead-qualification-team', { 'lead-qualifier': 'id-qualifier' })
    expect(team.nodes.find(n => n.type === 'agent_handover')!.config.agents).toEqual(['lead-qualifier'])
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
        if (Array.isArray(n.config.agents)) for (const a of n.config.agents as string[]) expect(STOCK.has(a), `${t.key}: ${n.id} lists ${a}`).toBe(true)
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
    expect(t).toMatchObject({ trigger: 'trigger.manual' })
    const g = build('order-help-desk')
    for (const x of ['flow.wait', 'guardrails', 'llm_chain', 'whatsapp', 'jeffi_stores', 'team']) expect(types(g).has(x), x).toBe(true)
    expect(g.nodes.find(n => n.id === 'ticket')!.config).toMatchObject({ resource: 'support_ticket', operation: 'create' })
    expect(g.nodes.find(n => n.id === 'task')!.config).toMatchObject({ operation: 'create_task', waitUntilDone: true })
    expect(g.nodes.find(n => n.type === 'flow.wait')!.config).toMatchObject({ resume: 'events', events: ['whatsapp.reply', 'custom'], name: 'helpdesk.closed' })
    // the wait leaves through a switch on what resumed it
    expect(exits(g, 'wait_by')).toEqual(['custom>closed', 'timeout>silent', 'whatsapp.reply>check'])
    expect(exits(g, 'check_verdict')).toEqual(['abusive>abuse', 'safe>answer', 'spam>spam'])
    expect(exits(g, 'answer')).toEqual(['answered>reply', 'unsure>ticket'])
    expect(exits(g, 'ticket')).toEqual(['error>task', 'out>task'])
    expect(exits(g, 'task_task_result')).toEqual(['done>resolved', 'timeout>stale'])
    expect(graphAgentIds(g)).toEqual([])
  })

  it('Hot lead routing: score, then a call, an email or a tag by band', () => {
    const t = getWorkflowTemplate('hot-lead-routing')!
    expect(t).toMatchObject({ trigger: 'trigger.manual' })
    const g = build('hot-lead-routing', AGENTS)
    for (const x of ['information_extractor', 'phone_call', 'send_email', 'contacts']) expect(types(g).has(x), x).toBe(true)
    expect(g.nodes.find(n => n.id === 'score')!.config).toMatchObject({ operation: 'score' })
    expect(exits(g, 'score')).toEqual(['cold>tag', 'error>unscored', 'hot>call', 'warm>intro'])
    expect(g.nodes.find(n => n.type === 'ai_agent')!.config.skillId).toBe('id-qualifier')
    expect(graphAgentIds(g)).toEqual(['id-qualifier'])
    expect(g.nodes.find(n => n.type === 'contacts' && n.config.operation === 'tag')!.config).toMatchObject({ tags: ['cold'], mode: 'add' })
  })

  it('Hot lead routing asks for the qualifier when the store has none', () => {
    const v = validateGraph(build('hot-lead-routing'), { toolNames: TOOLS })
    // the call has no agent to talk as: the one error is on the call, asking to pick it on its AI Agent
    expect(v.errors).toHaveLength(1)
    expect(v.errors[0]).toMatchObject({ nodeId: 'call', message: expect.stringContaining('Pick the agent') })
  })

  it('Order help desk validates with no setup at all', () => {
    expect(validateGraph(build('order-help-desk'), { toolNames: TOOLS }).errors).toEqual([])
  })
})

describe('templates on the generic input model', () => {
  const ids = { showcaseAgentId: 'agent-1', agents: AGENTS }
  const MANUAL = WORKFLOW_TEMPLATES.filter(t => t.trigger === 'trigger.manual')
  const CHANNEL = ['whatsapp.text', 'whatsapp.template', 'whatsapp.buttons', 'whatsapp.media', 'sms.template', 'link.send', 'call.place']

  it('has no audience, in the listing or in any file', () => {
    for (const t of WORKFLOW_TEMPLATES) {
      expect(t, t.key).not.toHaveProperty('audience')
      expect(t.file.workflow, t.key).not.toHaveProperty('audience')
    }
    for (const item of listWorkflowTemplates()) expect(item).not.toHaveProperty('audience')
  })

  it('reads no contact.* anywhere', () => {
    for (const t of WORKFLOW_TEMPLATES) {
      const text = JSON.stringify(t.file.workflow.graph)
      expect(text, t.key).not.toMatch(/\{\{=?\s*\$?contact\./)
      expect(text, t.key).not.toMatch(/\$contact\b/)
    }
  })

  it.each(MANUAL.map(t => [t.key, t] as const))('%s declares its inputs and names who the run is about', (_key, t) => {
    const g = t.build(ids)
    const trigger = triggerNode(g)!
    const inputs = workflowInputs(g)
    expect(Array.isArray(trigger.config.inputs) && trigger.config.inputs.length, 'declared on the trigger').toBeGreaterThan(0)
    expect(trigger.config.subject).toBe('phone')
    expect(subjectInput(g)).toBe('phone')
    expect(inputs.find(i => i.name === 'phone')).toMatchObject({ type: 'phone', required: true })
    for (const n of g.nodes) if (CHANNEL.includes(n.type)) expect(n.config.to, `${t.key}/${n.id}`).toBe('{{input.phone}}')
  })

  it.each(WORKFLOW_TEMPLATES.map(t => [t.key, t] as const))('%s validates with no input or contact warnings', (_key, t) => {
    const v = validateGraph(t.build(ids), { toolNames: TOOLS })
    expect(v.errors).toEqual([])
    expect(v.warnings.filter(w => /deprecated|not an input/.test(w.message))).toEqual([])
  })

  it('event templates keep an event trigger with no declared inputs and send nothing to a typed number', () => {
    for (const t of WORKFLOW_TEMPLATES.filter(x => x.trigger === 'trigger.event')) {
      const g = t.build(ids)
      expect(triggerNode(g)!.config.inputs, t.key).toBeUndefined()
      expect(workflowInputs(g).some(i => i.name === 'phone'), t.key).toBe(true)
      for (const n of g.nodes) if (CHANNEL.includes(n.type)) expect(n.config.to ?? '', `${t.key}/${n.id}`).toBe('')
    }
  })

  it('Showcase reach on call: the grouped schema, both calls carry the context, the site facts are seeded', () => {
    const t = getWorkflowTemplate('showcase-call')!
    expect(t.name).toBe('Showcase reach on call')
    const g = t.build(ids)
    const inputs = workflowInputs(g)
    const need = ['business_name', 'phone', 'category', 'city', 'language', 'source']
    const better = ['google_maps_url', 'reviews', 'notes', 'google_rating', 'rating_source', 'review_count', 'customers_like', 'services', 'address', 'hours', 'years_running', 'owner_name']
    expect(inputs.map(i => i.name)).toEqual([...need, ...better])
    // What the call needs first, what makes the site better after; the Maps link is the one boxed.
    expect(new Set(inputs.filter(i => need.includes(i.name)).map(i => i.group))).toEqual(new Set(['Needed for the call']))
    expect(new Set(inputs.filter(i => better.includes(i.name)).map(i => i.group))).toEqual(new Set(['Makes the site better']))
    expect(inputs.filter(i => i.highlight).map(i => i.name)).toEqual(['google_maps_url'])
    expect(inputs.find(i => i.name === 'language')!.options).toEqual([...LANGUAGES])
    expect(inputs.find(i => i.name === 'source')).toMatchObject({ type: 'select', required: true })
    // A shop found on the open map can be named as the source, in every template that asks for one.
    for (const key of ['showcase-call', 'showcase-whatsapp', 'showcase-short-calls', 'hot-lead-routing']) {
      expect(workflowInputs(getWorkflowTemplate(key)!.build(ids)).find(i => i.name === 'source')!.options, key).toContain('open_map')
    }
    for (const n of ['notes', 'reviews', 'customers_like', 'services']) expect(inputs.find(i => i.name === n)!.type, n).toBe('long_text')
    expect(inputs.filter(i => i.required).map(i => i.name)).toEqual(['business_name', 'phone', 'category', 'source'])
    // The notes fill the empty inputs before the call.
    expect(triggerNode(g)!.config.readNotes).toBe(true)
    const calls = g.nodes.filter(n => n.type === 'phone_call' && n.config.operation === 'place')
    expect(calls).toHaveLength(2)
    for (const c of calls) {
      expect(c.config).toMatchObject({ to: '{{input.phone}}' })
      // The agent hangs under the call, with the showcase tools; the instruction lives on it.
      const agent = g.nodes.find(n => n.type === 'ai_agent' && g.edges.some(e => e.kind === 'agent' && e.from === n.id && e.to === c.id))!
      expect(agent.config).toMatchObject({ skillId: 'agent-1', language: '{{input.language}}' })
      expect(agent.config.instruction).toContain('{{input.google_rating}}')
      const tools = g.edges.filter(e => e.kind === 'tool' && e.to === agent.id).map(e => g.nodes.find(n => n.id === e.from)!.config.toolName)
      expect(tools).toContain('startPreview')
      expect(tools).toContain('publishSite')
      // What the lead said (the declared outcomes) picks the exit; a call-back waits for the time they gave.
      const out = g.nodes.find(n => n.type === 'structured_output' && g.edges.some(e => e.kind === 'output' && e.from === n.id && e.to === agent.id))!
      const outcome = (out.config.fields as { name: string; values?: string[] }[]).find(f => f.name === 'outcome')!
      expect(outcome.values).toEqual(expect.arrayContaining(['interested', 'callback', 'not_interested']))
      const cb = g.edges.find(e => e.from === `${c.id}_result` && e.fromPort === 'callback')!
      expect(JSON.stringify(g.nodes.find(n => n.id === cb.to)!.config)).toContain(`{{nodes.${c.id}.output.callbackAt}}`)
    }
    expect(t.file.workflow.settings).toMatchObject({ alertOnFailure: true })
    // After the call, steps read what is known about the lead (what they said beats the run's inputs).
    expect(g.nodes.find(n => n.id === 'site_facts')!.config).toMatchObject({ businessName: '{{lead.business_name}}', whatTheyDo: '{{lead.category}}', city: '{{lead.city}}', address: '{{lead.address}}', hours: '{{lead.hours}}' })
  })

  it('a call-back waits for the time given on the call that just ended; a time already past counts as none', async () => {
    const g = getWorkflowTemplate('showcase-call')!.build(ids)
    const node = (id: string) => g.nodes.find(n => n.id === id)!
    const next = (from: string, port: string) => g.edges.filter(e => e.from === from && e.fromPort === port).map(e => e.to)
    const paths = [['call_result', 'cb_from_call', 'cb_known', 'cb_wait', 'call'], ['back_result', 'cb_from_back', 'cb_known', 'cb_wait', 'back'], ['nudge_result', 'fcb_from_nudge', 'fcb_known', 'fcb_wait', 'nudge']]
    for (const [result, set, known, wait, step] of paths) {
      expect(next(result, 'callback'), result).toEqual([set])
      expect(node(set).config.values).toEqual({ callbackAt: `{{nodes.${step}.output.callbackAt}}` })
      expect(next(set, 'out')).toEqual([known])
      expect(next(known, 'true')).toEqual([wait])
      expect(node(wait).config.date).toBe('{{vars.callbackAt}}')
    }
    const left = (id: string) => (node(id).config.conditions as { left: string }[])[0].left
    expect(left('fcb_known')).toBe(left('cb_known'))
    const given = (callbackAt: unknown) => renderTemplateAsync(left('cb_known'), { vars: { callbackAt } })
    expect(await given('2099-01-01T10:30:00.000Z')).toBe('2099-01-01T10:30:00.000Z')
    expect(await given('2020-01-01T10:30:00.000Z')).toBe('')
    expect(await given('')).toBe('')
    expect(await given(null)).toBe('')
  })

  it('Showcase sites are English unless chosen on the call, and show what customers like', () => {
    for (const key of ['showcase-call', 'showcase-short-calls']) {
      const sites = getWorkflowTemplate(key)!.build(ids).nodes.filter(n => n.type === 'showcase')
      expect(sites.length, key).toBeGreaterThan(0)
      for (const n of sites) {
        // The call's language is the agent's; the site's comes from what the owner chose on the call (addDetails).
        expect(n.config.language, `${key}/${n.id}`).toBeUndefined()
        if (n.config.highlights !== undefined) expect(n.config.highlights, `${key}/${n.id}`).toMatch(/^\{\{= \$input\.customers_like \? \$input\.customers_like : \(\$lead\.highlights \? \$lead\.highlights : /)
      }
    }
  })

  it('every Showcase call asks for the ready-made flags after the outcome and the call-back time', () => {
    for (const [key, n] of [['showcase-call', 3], ['showcase-callback', 1], ['showcase-short-calls', 2]] as const) {
      const outs = getWorkflowTemplate(key)!.build(ids).nodes.filter(x => x.type === 'structured_output')
      expect(outs, key).toHaveLength(n)
      for (const o of outs) expect((o.config.fields as unknown[]).slice(2), `${key}/${o.id}`).toEqual(READY_FLAGS.map(f => ({ ...f, type: 'string' })))
    }
  })

  it('Showcase on WhatsApp: the same schema without the call-only fields, plus the email its intro goes to', () => {
    const names = workflowInputs(getWorkflowTemplate('showcase-whatsapp')!.build(ids)).map(i => i.name)
    expect(names).toEqual(['business_name', 'phone', 'category', 'source', 'city', 'address', 'hours', 'google_maps_url', 'owner_name', 'language', 'email'])
  })

  it('owner templates send as the platform', () => {
    for (const t of WORKFLOW_TEMPLATES.filter(x => x.key.startsWith('owner-'))) {
      for (const n of t.build(ids).nodes) if (n.type.startsWith('whatsapp.')) expect(n.config.from, `${t.key}/${n.id}`).toBe('platform')
    }
  })

  // A list entry's services are the site's highlights when nobody said what customers like: the call never asks for them.
  it.each(['showcase-call', 'showcase-short-calls'])('%s: highlights fall back to the list entry\'s services', async key => {
    const exprs = getWorkflowTemplate(key)!.build(ids).nodes.map(n => (n.config as Record<string, unknown>).highlights).filter((h): h is string => typeof h === 'string')
    expect(exprs.length).toBeGreaterThan(0)
    for (const h of exprs) {
      expect(await renderTemplateAsync(h, { input: { services: ['Sweets', 'Savouries', 3] }, lead: {} })).toBe('Sweets\nSavouries')
      expect(await renderTemplateAsync(h, { input: { customers_like: 'Fresh ghee', services: ['Sweets'] }, lead: {} })).toBe('Fresh ghee')
      expect(await renderTemplateAsync(h, { input: {}, lead: { highlights: 'Gift boxes' } })).toBe('Gift boxes')
      expect(await renderTemplateAsync(h, { input: {}, lead: {} })).toBe('')
    }
  })
})
