import type { WorkflowAudience, WorkflowEdge, WorkflowGraph, WorkflowNode } from './types'

// Builtin starting graphs, cloned when a workflow is created. Pure data (no imports of the engine or the DB): the
// builtin Showcase agent is a database row, so its id is looked up at clone time and passed in as `showcaseAgentId`.

export interface TemplateIds {
  /** outreach_skills.id of the stock showcase-offer agent; '' when this store has none (the node then asks for an agent). */
  showcaseAgentId: string
  /** The store's stock agents by slug (outreach_skills.slug -> id). A template uses the ones it finds and leaves the rest out. */
  agents?: Readonly<Record<string, string>>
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
    node(['unsent', 'flow.stop', { reason: 'The intro message was not sent: {{nodes.intro.error}}' }, 'Message not sent'], 1, 3),
  ],
  edges: [
    edge('start', 'out', 'intro'),
    edge('intro', 'ok', 'reply'),
    edge('intro', 'error', 'unsent'),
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
    node(['unsent', 'flow.stop', { reason: 'The preview link was not sent: {{nodes.preview.error}}' }, 'Preview not sent'], 4, 1),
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
    edge('preview', 'error', 'unsent'),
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
    node(['unsent', 'flow.stop', { reason: 'The confirmation message was not sent: {{nodes.ask.error}}' }, 'Message not sent'], 1, 3),
  ],
  edges: [
    edge('start', 'out', 'ask'),
    edge('ask', 'ok', 'reply'),
    edge('ask', 'error', 'unsent'),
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

const have = (ids: TemplateIds, slugs: readonly string[]) => slugs.filter(s => ids.agents?.[s])
const nodeKey = (slug: string) => `agent_${slug.replace(/[^a-z0-9]+/gi, '_')}`

const SUPPORT_AGENTS = ['customer-support', 'shopping-assistant', 'callback-booking'] as const

/** A customer writes in: sentiment first (an unhappy one alerts the team), then a supervisor picks the agent; refunds wait for a person. */
const supportTriage = (ids: TemplateIds): WorkflowGraph => {
  const slugs = have(ids, SUPPORT_AGENTS)
  const nodes: WorkflowNode[] = [
    node(['start', 'trigger.manual', {}, 'Start'], 0, 2),
    node(['ask', 'whatsapp.text', { text: 'Hi {{contact.name}}, how can we help you today?' }, 'Ask'], 1, 2),
    node(['reply', 'wait.reply', { timeoutMinutes: 1440 }, 'Wait for reply'], 2, 2),
    node(['mood', 'ai.sentiment', { text: '{{nodes.last_reply.text}}' }, 'Mood'], 3, 2),
    node(['alert', 'notify.staff', { title: 'Unhappy customer: {{contact.name}}', message: '{{nodes.last_reply.text}}', severity: 'warning' }, 'Alert the team'], 4, 0),
    node(['route', 'agent.router', { agents: slugs, text: '{{nodes.last_reply.text}}', instruction: 'Refund or money-back requests go to customer-support.' }, 'Pick the agent'], 5, 2),
    node(['person', 'contact.handoff', { reason: 'Support triage: needs a person' }, 'Hand to a person'], 8, 5),
    node(['handled', 'end', { outcome: 'handled' }, 'Handled'], 10, 1),
    node(['handed', 'end', { outcome: 'handed_off' }, 'Handed off'], 10, 5),
    node(['silent', 'end', { outcome: 'no_reply' }, 'No reply'], 3, 4),
    node(['unsent', 'flow.stop', { reason: 'The first message was not sent: {{nodes.ask.error}}' }, 'Message not sent'], 1, 4),
  ]
  const edges: WorkflowEdge[] = [
    edge('start', 'out', 'ask'),
    edge('ask', 'ok', 'reply'),
    edge('ask', 'error', 'unsent'),
    edge('reply', 'reply', 'mood'),
    edge('reply', 'timeout', 'silent'),
    edge('mood', 'negative', 'alert'),
    edge('mood', 'neutral', 'route'),
    edge('mood', 'positive', 'route'),
    edge('alert', 'ok', 'route'),
    edge('alert', 'error', 'route'),
    edge('route', 'none', 'person'),
    edge('person', 'out', 'handed'),
  ]
  slugs.forEach((slug, i) => {
    const key = nodeKey(slug)
    const row = i * 2
    nodes.push(node([key, 'ai.agent', { skillId: ids.agents![slug], timeoutMinutes: 4320 }, slug], 8, row))
    edges.push(edge(key, 'done', 'handled'), edge(key, 'handed_off', 'handed'), edge(key, 'failed', 'person'))
    if (slug === 'customer-support') {
      nodes.push(
        node(['refund', 'human.approval', { title: 'Refund for {{contact.name}}', details: '{{nodes.last_reply.text}}', approvals: 1, timeoutMinutes: 1440 }, 'Approve the refund?'], 6, row),
        node(['declined', 'whatsapp.text', { text: 'We have looked at your request and cannot refund this one. Our team will write to you shortly.' }, 'Tell them no'], 7, row + 1),
        node(['refused', 'end', { outcome: 'refund_declined' }, 'Refund declined'], 8, row + 1)
      )
      edges.push(edge('route', slug, 'refund'), edge('refund', 'approved', key), edge('refund', 'rejected', 'declined'), edge('refund', 'timeout', 'person'), edge('declined', 'ok', 'refused'), edge('declined', 'error', 'refused'))
    } else edges.push(edge('route', slug, key))
  })
  return { nodes, edges }
}

const QUALIFY_AGENTS = ['lead-qualifier', 'callback-booking'] as const

/** A qualifier and a callback booker work the same lead at once; their results are summarised for the team and kept on the contact. */
const leadQualificationTeam = (ids: TemplateIds): WorkflowGraph => ({
  nodes: [
    node(['start', 'trigger.manual', {}, 'Start'], 0, 1),
    node(['team', 'agent.team', { agents: have(ids, QUALIFY_AGENTS), timeoutMinutes: 2880 }, 'Qualifier and callback booker'], 1, 1),
    node(['summary', 'ai.summarize', { text: '{{nodes.team.results}}', style: 'bullets' }, 'Summarise'], 2, 0),
    node(['note', 'contact.note', { text: '{{nodes.summary.summary}}' }, 'Keep the summary'], 3, 0),
    node(['tag', 'contact.tag', { tags: ['qualified'], mode: 'add' }, 'Tag: qualified'], 4, 0),
    node(['notify', 'notify.staff', { title: 'Lead qualified: {{contact.business_name}}', message: '{{nodes.summary.summary}}', severity: 'info' }, 'Tell the team'], 5, 0),
    node(['done', 'end', { outcome: 'qualified' }, 'Qualified'], 6, 0),
    node(['trouble', 'notify.staff', { title: 'Lead qualification failed: {{contact.business_name}}', message: 'The agents could not finish. Look at the run.', severity: 'warning' }, 'Tell the team'], 2, 2),
    node(['failed', 'end', { outcome: 'qualification_failed' }, 'Not qualified'], 3, 2),
  ],
  edges: [
    edge('start', 'out', 'team'),
    edge('team', 'done', 'summary'),
    edge('team', 'partial', 'summary'),
    edge('team', 'failed', 'trouble'),
    edge('summary', 'ok', 'note'),
    edge('summary', 'error', 'notify'),
    edge('note', 'ok', 'tag'),
    edge('note', 'error', 'tag'),
    edge('tag', 'ok', 'notify'),
    edge('tag', 'error', 'notify'),
    edge('notify', 'ok', 'done'),
    edge('notify', 'error', 'done'),
    edge('trouble', 'ok', 'failed'),
    edge('trouble', 'error', 'failed'),
  ],
})

/** A morning check-in, split A/B: buttons for half the customers, an open question for the rest. */
const feedbackPulse = (): WorkflowGraph => ({
  nodes: [
    node(['start', 'trigger.manual', {}, 'Start'], 0, 1),
    node(['morning', 'flow.wait_until', { mode: 'time_of_day', time: '10:00' }, 'Wait until 10:00'], 1, 1),
    node(['split', 'flow.split', { percent: 50 }, 'A/B'], 2, 1),
    node(['buttons', 'whatsapp.buttons', { body: 'How was your recent order?', buttons: ['Great', 'Okay', 'Not good'], timeoutMinutes: 2880 }, 'Ask with buttons'], 3, 0),
    node(['great', 'contact.tag', { tags: ['happy'], mode: 'add' }, 'Tag: happy'], 4, 0),
    node(['open', 'whatsapp.text', { text: 'Hi {{contact.name}}, how was your recent order? Tell us in your own words.' }, 'Ask openly'], 3, 2),
    node(['reply', 'wait.reply', { timeoutMinutes: 2880 }, 'Wait for reply'], 4, 2),
    node(['mood', 'ai.sentiment', { text: '{{nodes.last_reply.text}}' }, 'Mood'], 5, 2),
    node(['alert', 'notify.staff', { title: 'Unhappy customer: {{contact.name}}', message: 'Said: {{nodes.last_reply.text}}', severity: 'warning' }, 'Alert the team'], 6, 1),
    node(['good', 'end', { outcome: 'positive' }, 'Positive'], 6, 0),
    node(['okay', 'end', { outcome: 'neutral' }, 'Neutral'], 6, 2),
    node(['unhappy', 'end', { outcome: 'unhappy' }, 'Unhappy'], 7, 1),
    node(['silent', 'end', { outcome: 'no_answer' }, 'No answer'], 4, 3),
    node(['unsent', 'flow.stop', { reason: 'The question was not sent: {{nodes.open.error}}' }, 'Message not sent'], 3, 3),
  ],
  edges: [
    edge('start', 'out', 'morning'),
    edge('morning', 'out', 'split'),
    edge('split', 'a', 'buttons'),
    edge('split', 'b', 'open'),
    edge('buttons', 'Great', 'great'),
    edge('buttons', 'Okay', 'okay'),
    edge('buttons', 'Not good', 'alert'),
    edge('buttons', 'timeout', 'silent'),
    edge('great', 'ok', 'good'),
    edge('great', 'error', 'good'),
    edge('open', 'ok', 'reply'),
    edge('open', 'error', 'unsent'),
    edge('reply', 'reply', 'mood'),
    edge('reply', 'timeout', 'silent'),
    edge('mood', 'positive', 'good'),
    edge('mood', 'neutral', 'okay'),
    edge('mood', 'negative', 'alert'),
    edge('alert', 'ok', 'unhappy'),
    edge('alert', 'error', 'unhappy'),
  ],
})

/**
 * A customer writes in about an order. Either their reply or a "closed" event (another run or a person emitting
 * helpdesk.closed) ends the wait; the reply is checked, answered from the store's facts when the AI is sure, and
 * otherwise becomes a ticket plus a task for the team.
 */
const orderHelpDesk = (): WorkflowGraph => ({
  nodes: [
    node(['start', 'trigger.manual', {}, 'Start'], 0, 2),
    node(['ask', 'whatsapp.text', { text: 'Hi {{contact.name}}, what can we help you with about your order?' }, 'Ask'], 1, 2),
    node(['wait', 'wait.any', { events: ['whatsapp.reply', 'custom'], name: 'helpdesk.closed', timeoutMinutes: 1440 }, 'Reply or closed'], 2, 2),
    node(['check', 'ai.moderate', { text: '{{nodes.last_reply.text}}' }, 'Check the message'], 3, 2),
    node(['abuse', 'notify.staff', { title: 'Abusive message from {{contact.name}}', message: '{{nodes.last_reply.text}}', severity: 'warning' }, 'Alert the team'], 4, 0),
    node(['answer', 'ai.answer', { question: '{{nodes.last_reply.text}}', minConfidence: 60 }, 'Answer from the store'], 4, 2),
    node(['reply', 'whatsapp.text', { text: '{{nodes.answer.answer}}' }, 'Send the answer'], 5, 1),
    node(['ticket', 'support.ticket', { summary: '{{nodes.last_reply.text}}', priority: 'medium' }, 'Open a ticket'], 5, 3),
    node(['task', 'human.task', { title: 'Follow up with {{contact.name}}', details: '{{nodes.last_reply.text}}', assignee: 'Support', timeoutMinutes: 2880 }, 'Team follows up'], 6, 3),
    node(['answered', 'end', { outcome: 'answered' }, 'Answered'], 6, 1),
    node(['resolved', 'end', { outcome: 'resolved_by_team' }, 'Resolved by the team'], 7, 3),
    node(['stale', 'end', { outcome: 'team_did_not_finish' }, 'Task timed out'], 7, 4),
    node(['abusive', 'end', { outcome: 'abusive' }, 'Abusive'], 5, 0),
    node(['spam', 'end', { outcome: 'spam' }, 'Spam'], 4, 1),
    node(['closed', 'end', { outcome: 'closed' }, 'Closed'], 3, 4),
    node(['silent', 'end', { outcome: 'no_reply' }, 'No reply'], 3, 5),
    node(['unsent', 'flow.stop', { reason: 'The first message was not sent: {{nodes.ask.error}}' }, 'Message not sent'], 1, 4),
  ],
  edges: [
    edge('start', 'out', 'ask'),
    edge('ask', 'ok', 'wait'),
    edge('ask', 'error', 'unsent'),
    edge('wait', 'whatsapp.reply', 'check'),
    edge('wait', 'custom', 'closed'),
    edge('wait', 'timeout', 'silent'),
    edge('check', 'safe', 'answer'),
    edge('check', 'abusive', 'abuse'),
    edge('check', 'spam', 'spam'),
    edge('abuse', 'ok', 'abusive'),
    edge('abuse', 'error', 'abusive'),
    edge('answer', 'answered', 'reply'),
    edge('answer', 'unsure', 'ticket'),
    edge('reply', 'ok', 'answered'),
    edge('reply', 'error', 'ticket'),
    edge('ticket', 'ok', 'task'),
    edge('ticket', 'error', 'task'),
    edge('task', 'done', 'resolved'),
    edge('task', 'timeout', 'stale'),
  ],
})

/** Scores a new lead against a rubric: hot ones get a call from the qualifier, warm ones a WhatsApp template, cold ones a tag. */
const hotLeadRouting = (ids: TemplateIds): WorkflowGraph => ({
  nodes: [
    node(['start', 'trigger.manual', {}, 'Start'], 0, 1),
    node(['score', 'ai.score', {
      text: 'Business: {{contact.business_name}}. Category: {{contact.category}}. City: {{contact.city}}. Source: {{contact.source}}.',
      rubric: 'A high score is a business that sells products and would gain from an online store or a website soon: an established shop, a clear product category, a city we serve. A low score is a business with no products to sell online, or too little known about it.',
      hot: 70,
      warm: 40,
      name: 'lead_score',
    }, 'Score the lead'], 1, 1),
    node(['call', 'call.place', { skillId: ids.agents?.['lead-qualifier'] ?? '', timeoutMinutes: 90 }, 'Qualifier calls'], 2, 0),
    node(['intro', 'whatsapp.template', { template: 'details_needed', variables: {} }, 'WhatsApp intro'], 2, 1),
    node(['tag', 'contact.tag', { tags: ['cold'], mode: 'add' }, 'Tag: cold'], 2, 2),
    node(['called', 'end', { outcome: 'qualifier_called' }, 'Qualifier called'], 3, 0),
    node(['nurture', 'end', { outcome: 'nurture' }, 'Nurture'], 3, 1),
    node(['cold', 'end', { outcome: 'cold' }, 'Cold'], 3, 2),
    node(['unscored', 'end', { outcome: 'score_failed' }, 'Could not score'], 2, 3),
    node(['unreachable', 'end', { outcome: 'call_failed' }, 'Call failed'], 3, 3),
    node(['unsent', 'flow.stop', { reason: 'The WhatsApp intro was not sent: {{nodes.intro.error}}' }, 'Intro not sent'], 4, 1),
  ],
  edges: [
    edge('start', 'out', 'score'),
    edge('score', 'hot', 'call'),
    edge('score', 'warm', 'intro'),
    edge('score', 'cold', 'tag'),
    edge('score', 'error', 'unscored'),
    edge('call', 'answered', 'called'),
    edge('call', 'no_answer', 'intro'),
    edge('call', 'failed', 'unreachable'),
    edge('intro', 'ok', 'nurture'),
    edge('intro', 'error', 'unsent'),
    edge('tag', 'ok', 'cold'),
    edge('tag', 'error', 'cold'),
  ],
})

interface OwnerFollowUp {
  event: string
  days?: number
  trigger: string
  slug: string
  goal: string
  /** The second try, a day or more later, when the owner did not answer the first. */
  retryGoal: string
  retryAfterMinutes: number
  done: string
  handedTitle: string
  silentTitle: string
  silent: string
}

/**
 * A platform event reaches a store owner: the owner agent talks first; if the owner stays silent it tries once more
 * after a wait inside the calling hours, and then tells the team. A hand-off from the agent goes to the team at once.
 * The agent's slug may be missing on a store that never seeded it: the node then asks for an agent.
 */
const ownerFollowUp = (ids: TemplateIds, o: OwnerFollowUp): WorkflowGraph => {
  const skillId = ids.agents?.[o.slug] ?? ''
  const who = '{{contact.owner_name}} of {{contact.business_name}}'
  return {
    nodes: [
      node(['start', 'trigger.event', { event: o.event, ...(o.days ? { days: o.days } : {}) }, o.trigger], 0, 1),
      node(['first', 'ai.agent', { skillId, instruction: o.goal, timeoutMinutes: 2880 }, 'Owner agent'], 1, 1),
      node(['wait', 'delay', { minutes: o.retryAfterMinutes, callingHoursOnly: true }, 'Wait before trying again'], 2, 2),
      node(['second', 'ai.agent', { skillId, instruction: o.retryGoal, timeoutMinutes: 2880 }, 'Second try'], 3, 2),
      node(['handoff', 'notify.staff', { title: o.handedTitle, message: `${who} needs a person. Open the run for the conversation.`, severity: 'warning' }, 'Tell the team'], 3, 0),
      node(['quiet', 'notify.staff', { title: o.silentTitle, message: `${who} has not answered two messages. Open the run for what was said.`, severity: 'info' }, 'Tell the team'], 4, 3),
      node(['finished', 'end', { outcome: o.done }, 'Handled'], 4, 1),
      node(['handed', 'end', { outcome: 'handed_off' }, 'Handed off'], 4, 0),
      node(['silent', 'end', { outcome: o.silent }, 'No answer'], 5, 3),
    ],
    edges: [
      edge('start', 'out', 'first'),
      edge('first', 'done', 'finished'),
      edge('first', 'handed_off', 'handoff'),
      edge('first', 'failed', 'wait'),
      edge('wait', 'out', 'second'),
      edge('second', 'done', 'finished'),
      edge('second', 'handed_off', 'handoff'),
      edge('second', 'failed', 'quiet'),
      edge('handoff', 'ok', 'handed'),
      edge('handoff', 'error', 'handed'),
      edge('quiet', 'ok', 'silent'),
      edge('quiet', 'error', 'silent'),
    ],
  }
}

const trialEndingConvert = (ids: TemplateIds): WorkflowGraph =>
  ownerFollowUp(ids, {
    event: 'trial.ending',
    days: 3,
    trigger: 'Trial ending soon',
    slug: 'owner-trial-conversion',
    goal: 'Their free trial ends soon. Tell them when, explain the plans from the plans table and help them continue if they want to.',
    retryGoal: 'A gentle second reminder that the trial is ending. Offer the plans page once; accept a no.',
    retryAfterMinutes: 1440,
    done: 'trial_handled',
    handedTitle: 'Trial ending: owner needs a person',
    silentTitle: 'Trial ending: no answer from the owner',
    silent: 'no_answer',
  })

const walletLowTopUp = (ids: TemplateIds): WorkflowGraph =>
  ownerFollowUp(ids, {
    event: 'wallet.low',
    trigger: 'Wallet balance low',
    slug: 'owner-wallet-topup',
    goal: 'The wallet balance is under the minimum. Tell them the balance and send the wallet page; payment happens on the page.',
    retryGoal: 'A gentle second reminder that the wallet is still under the minimum. Send the wallet page once.',
    retryAfterMinutes: 1440,
    done: 'wallet_handled',
    handedTitle: 'Wallet low: owner needs a person',
    silentTitle: 'Wallet low: no answer from the owner',
    silent: 'no_answer',
  })

const kybRejectedFix = (ids: TemplateIds): WorkflowGraph =>
  ownerFollowUp(ids, {
    event: 'kyb.rejected',
    trigger: 'Verification rejected',
    slug: 'owner-kyb-followup',
    goal: 'Their business verification was rejected. Say which documents need fixing and why, as the verification status shows, and send the upload page.',
    retryGoal: 'A second, kind reminder that the verification still needs fixing. Send the upload page once.',
    retryAfterMinutes: 2880,
    done: 'kyb_handled',
    handedTitle: 'Verification rejected: owner needs a person',
    silentTitle: 'Verification rejected: no answer from the owner',
    silent: 'no_answer',
  })

const setupStalledCoach = (ids: TemplateIds): WorkflowGraph =>
  ownerFollowUp(ids, {
    event: 'setup.stalled',
    days: 3,
    trigger: 'Setup stalled',
    slug: 'owner-onboarding-coach',
    goal: 'Their store setup stopped partway. Find the next unfinished step on the setup checklist and help them do it.',
    retryGoal: 'A second, short check-in on the next setup step. Offer to book a call if that is easier.',
    retryAfterMinutes: 4320,
    done: 'setup_handled',
    handedTitle: 'Setup stalled: owner needs a person',
    silentTitle: 'Setup stalled: no answer from the owner',
    silent: 'no_answer',
  })

const whatsappNotLinkedHelp = (ids: TemplateIds): WorkflowGraph =>
  ownerFollowUp(ids, {
    event: 'whatsapp.unlinked',
    days: 3,
    trigger: 'WhatsApp not linked',
    slug: 'owner-whatsapp-link-helper',
    goal: 'No WhatsApp number is linked to their store yet. Offer to guide them through linking theirs, one step at a time.',
    retryGoal: 'A second, short offer to help link their WhatsApp number. Send the WhatsApp page once.',
    retryAfterMinutes: 4320,
    done: 'whatsapp_handled',
    handedTitle: 'WhatsApp not linked: owner needs a person',
    silentTitle: 'WhatsApp not linked: no answer from the owner',
    silent: 'no_answer',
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
  {
    key: 'support-triage',
    name: 'Support triage',
    description: 'A customer writes in: check the mood, let a supervisor pick the right support agent, and have a person approve refunds first.',
    audience: 'shopper',
    trigger: 'trigger.manual',
    build: supportTriage,
  },
  {
    key: 'lead-qualification-team',
    name: 'Lead qualification team',
    description: 'A qualifier and a callback booker work a lead together; the results are summarised, kept on the contact and sent to your team.',
    audience: 'lead',
    trigger: 'trigger.manual',
    build: leadQualificationTeam,
  },
  {
    key: 'feedback-pulse',
    name: 'Feedback pulse',
    description: 'At 10:00 India time ask how an order went, with buttons for half the customers and an open question for the rest; unhappy answers alert your team.',
    audience: 'shopper',
    trigger: 'trigger.manual',
    build: feedbackPulse,
  },
  {
    key: 'order-help-desk',
    name: 'Order help desk',
    description: 'A customer writes in about an order: check the message, answer from the store’s facts when the AI is sure, otherwise open a ticket and give your team a task.',
    audience: 'shopper',
    trigger: 'trigger.manual',
    build: orderHelpDesk,
  },
  {
    key: 'hot-lead-routing',
    name: 'Hot lead routing',
    description: 'Scores a lead against a rubric: hot leads get a call from the qualifier, warm ones a WhatsApp message, cold ones a tag.',
    audience: 'lead',
    trigger: 'trigger.manual',
    build: hotLeadRouting,
  },
  {
    key: 'owner-trial-ending',
    name: 'Trial ending → convert',
    description: 'A few days before a store’s trial ends, the trial agent explains the plans and helps the owner continue; no answer, one more try a day later, then your team hears.',
    audience: 'owner',
    trigger: 'trigger.event',
    build: trialEndingConvert,
  },
  {
    key: 'owner-wallet-low',
    name: 'Wallet low → top up',
    description: 'When a store’s wallet drops under its minimum, the wallet agent tells the owner and sends the wallet page; no answer, one more try the next day, then your team hears.',
    audience: 'owner',
    trigger: 'trigger.event',
    build: walletLowTopUp,
  },
  {
    key: 'owner-kyb-rejected',
    name: 'KYB rejected → fix documents',
    description: 'When verification is rejected, the KYB agent says what to fix and sends the upload page; no answer, one more try two days later, then your team hears.',
    audience: 'owner',
    trigger: 'trigger.event',
    build: kybRejectedFix,
  },
  {
    key: 'owner-setup-stalled',
    name: 'Setup stalled → coach',
    description: 'When a live store has not finished setup after a few days, the onboarding coach helps with the next step; no answer, one more try three days later, then your team hears.',
    audience: 'owner',
    trigger: 'trigger.event',
    build: setupStalledCoach,
  },
  {
    key: 'owner-whatsapp-unlinked',
    name: 'WhatsApp not linked → help',
    description: 'When a store has no WhatsApp number linked after a few days, the link helper guides the owner through it; no answer, one more try three days later, then your team hears.',
    audience: 'owner',
    trigger: 'trigger.event',
    build: whatsappNotLinkedHelp,
  },
]

export const getWorkflowTemplate = (key: string): WorkflowTemplate | null => WORKFLOW_TEMPLATES.find(t => t.key === key) ?? null

/** For the picker: no graph. */
export const listWorkflowTemplates = (): Pick<WorkflowTemplate, 'key' | 'name' | 'description' | 'audience' | 'trigger'>[] =>
  WORKFLOW_TEMPLATES.map(({ key, name, description, audience, trigger }) => ({ key, name, description, audience, trigger }))

export const EMPTY_GRAPH: WorkflowGraph = { nodes: [], edges: [] }
