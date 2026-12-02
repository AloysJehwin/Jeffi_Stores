import type { WorkflowAudience, WorkflowEdge, WorkflowGraph, WorkflowNode } from './types'

// Builtin starting graphs, cloned when a workflow is created. Pure data (no imports of the engine or the DB): the
// builtin Showcase agent is a database row, so its id is looked up at clone time and passed in as `showcaseAgentId`.

export interface TemplateIds {
  /** outreach_skills.id of the stock showcase-offer agent; '' when this store has none (the node then asks for an agent). */
  showcaseAgentId: string
}

export interface WorkflowTemplate {
  key: string
  name: string
  description: string
  audience: WorkflowAudience
  /** The trigger node's type, for the picker. */
  trigger: string
  build: (ids: TemplateIds) => WorkflowGraph
}

type Spec = [id: string, type: string, config: Record<string, unknown>, label?: string]

/** Nodes laid out in columns: `col` and `row` are grid slots. */
function node([id, type, config, label]: Spec, col: number, row: number): WorkflowNode {
  return { id, type, ...(label ? { label } : {}), config, position: { x: col * 280, y: row * 150 } }
}

const edge = (from: string, fromPort: string, to: string): WorkflowEdge => ({ id: `${from}.${fromPort}>${to}`, from, fromPort, to })

const showcaseWhatsapp = (ids: TemplateIds): WorkflowGraph => ({
  nodes: [
    node(['start', 'trigger.manual', {}, 'Start'], 0, 1),
    node(['intro', 'whatsapp.template', { template: 'details_needed', variables: {} }, 'Intro message'], 1, 1),
    node(['reply', 'wait.reply', { timeoutMinutes: 2880 }, 'Wait for reply'], 2, 1),
    node(['classify', 'ai.classify', { text: '{{nodes.last_reply.text}}', labels: ['interested', 'not_interested', 'later'], instruction: 'Are they interested in a free website for their business?' }, 'Interested?'], 3, 1),
    node(['agent', 'ai.agent', { skillId: ids.showcaseAgentId, instruction: 'Learn what the business does, then get the site started.', timeoutMinutes: 4320 }, 'Showcase agent'], 4, 0),
    node(['build', 'showcase.build', { timeoutMinutes: 30 }, 'Build the site'], 5, 0),
    node(['preview', 'link.send', { link: 'preview' }, 'Send preview'], 6, 0),
    node(['decision', 'wait.reply', { timeoutMinutes: 2880 }, 'Wait for decision'], 7, 0),
    node(['decide', 'ai.classify', { text: '{{nodes.last_reply.text}}', labels: ['yes', 'no', 'question'], instruction: 'Do they want the site to go live?' }, 'Go live?'], 8, 0),
    node(['publish', 'showcase.publish', {}, 'Publish'], 9, 0),
    node(['published', 'end', { outcome: 'published' }, 'Published'], 10, 0),
    node(['later', 'delay', { minutes: 1440, callingHoursOnly: true }, 'Try again tomorrow'], 4, 2),
    node(['person', 'contact.handoff', { reason: 'Showcase workflow: needs a person' }, 'Hand to a person'], 8, 2),
    node(['handed', 'end', { outcome: 'handed_off' }, 'Handed off'], 9, 2),
    node(['declined', 'end', { outcome: 'not_interested' }, 'Not interested'], 4, 3),
    node(['silent', 'end', { outcome: 'no_reply' }, 'No reply'], 3, 3),
  ],
  edges: [
    edge('start', 'out', 'intro'),
    edge('intro', 'ok', 'reply'),
    edge('intro', 'error', 'silent'),
    edge('reply', 'reply', 'classify'),
    edge('reply', 'timeout', 'silent'),
    edge('classify', 'interested', 'agent'),
    edge('classify', 'later', 'later'),
    edge('classify', 'not_interested', 'declined'),
    edge('classify', 'other', 'person'),
    edge('later', 'out', 'intro'),
    edge('agent', 'done', 'build'),
    edge('agent', 'handed_off', 'handed'),
    edge('agent', 'failed', 'person'),
    edge('build', 'ready', 'preview'),
    edge('build', 'failed', 'person'),
    edge('preview', 'ok', 'decision'),
    edge('preview', 'error', 'person'),
    edge('decision', 'reply', 'decide'),
    edge('decision', 'timeout', 'silent'),
    edge('decide', 'yes', 'publish'),
    edge('decide', 'no', 'declined'),
    edge('decide', 'question', 'person'),
    edge('decide', 'other', 'person'),
    edge('publish', 'ok', 'published'),
    edge('publish', 'error', 'person'),
    edge('person', 'out', 'handed'),
  ],
})

const showcaseCall = (ids: TemplateIds): WorkflowGraph => ({
  nodes: [
    node(['start', 'trigger.manual', {}, 'Start'], 0, 1),
    node(['call', 'call.place', { skillId: ids.showcaseAgentId, timeoutMinutes: 90 }, 'First call'], 1, 1),
    node(['build', 'showcase.build', { timeoutMinutes: 30 }, 'Build the site'], 2, 0),
    node(['preview', 'link.send', { link: 'preview' }, 'Send preview'], 3, 0),
    node(['sent', 'end', { outcome: 'preview_sent' }, 'Preview sent'], 4, 0),
    node(['wait', 'delay', { minutes: 240, callingHoursOnly: true }, 'Try again later'], 2, 2),
    node(['again', 'call.place', { skillId: ids.showcaseAgentId, timeoutMinutes: 90 }, 'Second call'], 3, 2),
    node(['unreachable', 'end', { outcome: 'unreachable' }, 'Unreachable'], 4, 2),
    node(['broken', 'end', { outcome: 'build_failed' }, 'Build failed'], 3, 1),
    node(['failed', 'end', { outcome: 'call_failed' }, 'Call failed'], 2, 3),
  ],
  edges: [
    edge('start', 'out', 'call'),
    edge('call', 'answered', 'build'),
    edge('call', 'no_answer', 'wait'),
    edge('call', 'failed', 'failed'),
    edge('wait', 'out', 'again'),
    edge('again', 'answered', 'build'),
    edge('again', 'no_answer', 'unreachable'),
    edge('again', 'failed', 'failed'),
    edge('build', 'ready', 'preview'),
    edge('build', 'failed', 'broken'),
    edge('preview', 'ok', 'sent'),
    edge('preview', 'error', 'broken'),
  ],
})

const reviewAfterDelivery = (): WorkflowGraph => ({
  nodes: [
    node(['start', 'trigger.event', { event: 'order.delivered' }, 'Order delivered'], 0, 0),
    node(['wait', 'delay', { minutes: 2880, callingHoursOnly: false }, 'Wait 2 days'], 1, 0),
    node(['review', 'tool', { tool: 'sendReviewLink', args: {} }, 'Send review link'], 2, 0),
    node(['asked', 'end', { outcome: 'review_requested' }, 'Review requested'], 3, 0),
    node(['skipped', 'end', { outcome: 'review_not_sent' }, 'Not sent'], 3, 1),
  ],
  edges: [edge('start', 'out', 'wait'), edge('wait', 'out', 'review'), edge('review', 'ok', 'asked'), edge('review', 'error', 'skipped')],
})

const codConfirm = (): WorkflowGraph => ({
  nodes: [
    node(['start', 'trigger.event', { event: 'order.placed_cod' }, 'COD order placed'], 0, 1),
    node(['ask', 'whatsapp.template', { template: 'order/confirmed', variables: {} }, 'Ask to confirm'], 1, 1),
    node(['reply', 'wait.reply', { timeoutMinutes: 720 }, 'Wait for reply'], 2, 1),
    node(['classify', 'ai.classify', { text: '{{nodes.last_reply.text}}', labels: ['confirm', 'cancel', 'question'], instruction: 'Do they confirm the cash-on-delivery order, refuse it, or ask something?' }, 'Confirm?'], 3, 1),
    node(['yes', 'tool', { tool: 'confirmCodOrder', args: { confirmed: true } }, 'Record: confirmed'], 4, 0),
    node(['no', 'tool', { tool: 'confirmCodOrder', args: { confirmed: false, note: '{{nodes.last_reply.text}}' } }, 'Record: refused'], 4, 1),
    node(['person', 'contact.handoff', { reason: 'COD confirmation: customer needs a person' }, 'Hand to a person'], 4, 2),
    node(['confirmed', 'end', { outcome: 'confirmed' }, 'Confirmed'], 5, 0),
    node(['refused', 'end', { outcome: 'refused' }, 'Refused'], 5, 1),
    node(['handed', 'end', { outcome: 'handed_off' }, 'Handed off'], 5, 2),
    node(['silent', 'end', { outcome: 'no_reply' }, 'No reply'], 3, 3),
  ],
  edges: [
    edge('start', 'out', 'ask'),
    edge('ask', 'ok', 'reply'),
    edge('ask', 'error', 'silent'),
    edge('reply', 'reply', 'classify'),
    edge('reply', 'timeout', 'person'),
    edge('classify', 'confirm', 'yes'),
    edge('classify', 'cancel', 'no'),
    edge('classify', 'question', 'person'),
    edge('classify', 'other', 'person'),
    edge('yes', 'ok', 'confirmed'),
    edge('yes', 'error', 'person'),
    edge('no', 'ok', 'refused'),
    edge('no', 'error', 'person'),
    edge('person', 'out', 'handed'),
  ],
})

export const WORKFLOW_TEMPLATES: readonly WorkflowTemplate[] = [
  {
    key: 'showcase-whatsapp',
    name: 'Showcase on WhatsApp',
    description: 'Message a lead, classify the reply, let the Showcase agent take over, build a preview, send it and publish on a yes.',
    audience: 'lead',
    trigger: 'trigger.manual',
    build: showcaseWhatsapp,
  },
  {
    key: 'showcase-call',
    name: 'Showcase by call',
    description: 'Call a lead; when they pick up, build the preview and send the link. No answer: try once more later.',
    audience: 'lead',
    trigger: 'trigger.manual',
    build: showcaseCall,
  },
  {
    key: 'review-after-delivery',
    name: 'Review after delivery',
    description: 'Two days after an order is delivered, send the customer a link to review it.',
    audience: 'shopper',
    trigger: 'trigger.event',
    build: reviewAfterDelivery,
  },
  {
    key: 'cod-confirm',
    name: 'Confirm cash-on-delivery orders',
    description: 'Ask the customer to confirm a COD order on WhatsApp, record the answer and hand questions to your team.',
    audience: 'shopper',
    trigger: 'trigger.event',
    build: codConfirm,
  },
]

export const getWorkflowTemplate = (key: string): WorkflowTemplate | null => WORKFLOW_TEMPLATES.find(t => t.key === key) ?? null

/** For the picker: no graph. */
export const listWorkflowTemplates = (): Pick<WorkflowTemplate, 'key' | 'name' | 'description' | 'audience' | 'trigger'>[] =>
  WORKFLOW_TEMPLATES.map(({ key, name, description, audience, trigger }) => ({ key, name, description, audience, trigger }))

export const EMPTY_GRAPH: WorkflowGraph = { nodes: [], edges: [] }
