import { OWNER_TRIGGER_EVENTS, STORE_TRIGGER_EVENTS } from '../node-manifest'
import { aiVoiceSummary } from '../nodes/ai-voice-library'
import type { WorkflowNode } from '../types'

// Browser-safe: the one line of config each node shows on the canvas card.

const isStr = (v: unknown): v is string => typeof v === 'string'
const short = (s: string, n = 34) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)

/** One line of the node's key config for the canvas card. */
export function nodeSummary(n: WorkflowNode, names: { agents?: Record<string, string>; lists?: Record<string, string>; workflows?: Record<string, string> } = {}): string {
  const own = aiVoiceSummary(n, names)
  if (own !== null) return own
  const c = n.config ?? {}
  const f = (k: string) => (isStr(c[k]) ? (c[k] as string) : '')
  switch (n.type) {
    case 'whatsapp': {
      const op = f('operation') || 'send_message'
      if (op === 'send_template') return f('template') || 'Pick a template'
      if (op === 'wait_reply') return 'Waits for a reply'
      if (op === 'send_message' && f('messageType') && !['text', 'buttons'].includes(f('messageType'))) return f('caption') ? short(f('caption')) : `Send ${f('messageType')}`
      return short(f('text')) || 'Write a message'
    }
    case 'sms': return f('template') || 'Pick an SMS'
    case 'send_email': return f('subject') ? short(f('subject')) : 'Write an email'
    case 'trigger.list': return f('listId') ? `List: ${names.lists?.[f('listId')] ?? 'selected'}` : 'Pick a list'
    case 'trigger.event': return [...STORE_TRIGGER_EVENTS, ...OWNER_TRIGGER_EVENTS].find(e => e.value === f('event'))?.label ?? (f('event') || 'Pick an event')
    case 'whatsapp.template': return f('template') || 'Pick a template'
    case 'sms.template': return f('template') || 'Pick an SMS'
    case 'whatsapp.text': return short(f('text')) || 'Write a message'
    case 'link.send': return `${f('link') || 'preview'} link`
    case 'call.place': {
      // An older call names its agent itself; a new one has an AI Agent attached.
      const agent = f('skillId') ? (names.agents?.[f('skillId')] ?? 'agent') : ''
      const to = f('to') ? short(f('to'), 20) : "the run's phone"
      return agent ? `Call ${to} with ${agent}` : f('to') ? `Call ${to}` : "Call the run's phone"
    }
    case 'agent.voice': return f('skillId') ? (names.agents?.[f('skillId')] ?? 'Agent selected') : 'Pick an agent'
    case 'voice.stt': case 'voice.tts': {
      const parts = [f('provider') !== 'auto' ? f('provider') : '', f('voice'), f('model'), f('language')].filter(Boolean)
      return parts.length ? short(parts.join(' · ')) : 'Providers setting'
    }
    case 'ai.agent': return f('skillId') ? (names.agents?.[f('skillId')] ?? 'Agent selected') : 'Pick an agent'
    case 'trigger.manual': case 'trigger.webhook': case 'trigger.workflow': return Array.isArray(c.inputs) && c.inputs.length ? `${c.inputs.length} inputs` : ''
    case 'wait.reply': return `Up to ${c.timeoutMinutes ?? '?'} min`
    case 'wait.event': return `${f('event') || 'event'} · ${c.timeoutMinutes ?? '?'} min`
    case 'delay': return `${c.minutes ?? '?'} min${c.callingHoursOnly ? ' (calling hours)' : ''}`
    case 'logic.if': return short(`${f('value')} ${f('op')} ${f('compare')}`.trim())
    case 'logic.switch': return short(f('value')) || 'Pick a value'
    case 'ai.classify': return Array.isArray(c.labels) ? short((c.labels as unknown[]).join(', ')) : ''
    case 'ai.respond': return short(f('instruction'))
    case 'end': return f('outcome') || 'done'
    case 'contact.handoff': return short(f('reason'))
    case 'tool': return f('tool') || 'Pick a tool'
    case 'http.request': return short(f('url'))
    case 'slack.message': case 'discord.message': case 'teams.message': case 'telegram.message': return short(f('text')) || 'Write a message'
    case 'sheets.append': return c.values && typeof c.values === 'object' && !Array.isArray(c.values) ? short(Object.keys(c.values as object).join(', ')) || 'Add columns' : 'Add columns'
    case 'gmail.send': return short(f('subject')) || 'Write an email'
    case 'gmail.reply': return short(f('body')) || 'Write a reply'
    case 'gmail.search': return short(f('query')) || 'Write a search'
    case 'gmail.get': case 'gmail.label': case 'gmail.mark_read': return short(f('messageId')) || 'Pick a message'
    case 'trigger.gmail': return short(f('query')) || 'in:inbox is:unread'
    case 'calendar.create': return short(`${f('title')} ${f('start')}`.trim()) || 'Add an event'
    case 'calendar.update': case 'calendar.cancel': case 'calendar.get': return short(f('eventId')) || 'Pick an event'
    case 'calendar.list': return short(f('query')) || 'Upcoming events'
    case 'calendar.find_slots': return `${f('slotMinutes') || 30} min slots`
    case 'trigger.calendar': return f('mode') === 'new_event' ? 'New event' : `${f('minutesBefore') || 15} min before`
    case 'agent.router': case 'agent.team': return Array.isArray(c.agents) && c.agents.length ? short((c.agents as unknown[]).join(', ')) : 'Pick agents'
    case 'flow.subworkflow': return f('workflowId') ? (names.workflows?.[f('workflowId')] ?? 'Workflow selected') : 'Pick a workflow'
    case 'flow.split': return `${c.percent ?? 50}% to a`
    case 'flow.wait_until': return c.mode === 'date' ? short(f('date')) || 'Pick a date' : `Until ${f('time') || '10:00'} IST`
    case 'flow.stop': return short(f('reason'))
    case 'data.lookup': return `${f('kind') || 'contact'}${f('ref') ? ` ${short(f('ref'), 16)}` : ''}`
    case 'data.transform': return c.values && typeof c.values === 'object' ? short(Object.keys(c.values as object).join(', ')) : ''
    case 'data.date': return `${f('op') || 'add'} ${c.amount ?? ''} ${f('unit')}`.trim()
    case 'list.add': return f('listId') ? `List: ${names.lists?.[f('listId')] ?? 'selected'}` : 'Pick a list'
    case 'contact.tag': return Array.isArray(c.tags) ? short((c.tags as unknown[]).join(', ')) : ''
    case 'contact.note': return short(f('text'))
    case 'ai.extract': return Array.isArray(c.fields) ? short((c.fields as unknown[]).join(', ')) : ''
    case 'ai.translate': return f('language')
    case 'ai.generate': return short(f('prompt'))
    case 'whatsapp.media': return `${f('mediaKind') || 'image'}: ${short(f('url'), 24)}`
    case 'whatsapp.buttons': return Array.isArray(c.buttons) ? short((c.buttons as unknown[]).join(' / ')) : ''
    case 'email.send': return short(f('subject'))
    case 'email.outreach': return short(f('subject')) || 'Write the first mail'
    case 'store.preview': return short(f('name'))
    case 'message.send': return short(`${(f('order') || 'whatsapp,sms,email').split(',').join(' › ')}: ${f('text')}`, 40)
    case 'data.validate': return short([f('phone') && 'phone', f('email') && 'email', c.required && typeof c.required === 'object' && Object.keys(c.required as object).length ? `${Object.keys(c.required as object).length} required` : ''].filter(Boolean).join(', ')) || 'Pick what to check'
    case 'notify.staff': case 'human.approval': return short(f('title'))
    case 'store.order': return short(f('order'))
    case 'flow.dedupe': return `Once per ${Number(c.window ?? 30) > 0 ? `${c.window ?? 30} days` : 'contact, ever'}${f('key') ? ` · ${short(f('key'), 18)}` : ''}`
    case 'flow.business_hours': return `${f('start') || '10:00'}–${f('end') || '19:00'} IST · ${Array.isArray(c.days) ? c.days.length : 6} days`
    case 'wait.any': return `${Array.isArray(c.events) && c.events.length ? short((c.events as unknown[]).join(' / ')) : 'pick events'} · ${c.timeoutMinutes ?? '?'} min`
    case 'event.emit': return short(f('name')) || 'Name the event'
    case 'data.math': return short(`${f('name') || '?'} = ${f('expression')}`)
    case 'data.random': return c.mode === 'integer' ? `${c.min ?? 1} to ${c.max ?? 100}` : Array.isArray(c.values) && c.values.length ? short((c.values as unknown[]).join(', ')) : 'Add values'
    case 'data.json': return `${c.mode === 'stringify' ? 'stringify' : 'parse'}${f('name') ? ` → ${f('name')}` : ''}`
    case 'ai.score': return short(f('rubric')) || 'Write a rubric'
    case 'ai.decide': return short(f('question')) || 'Ask a question'
    case 'ai.answer': return short(f('question'))
    case 'ai.moderate': return short(f('text'))
    case 'contact.check': return `Can we reach them: ${f('channel') || 'any'}`
    case 'contact.consent': return short(`WhatsApp opt-in from ${f('source') || '…'}`)
    case 'store.review_request': case 'store.product_link': return short(f('product')) || 'First unreviewed product'
    case 'store.track_shipment': return short(f('order')) || 'This run’s order'
    case 'store.product_search': return short(f('query'))
    case 'store.checkout_link': return f('via') || 'sms'
    case 'store.cod_confirm': return f('confirmed') === 'no' ? 'Refused' : 'Confirmed'
    case 'support.ticket': return short(f('summary'))
    case 'human.task': return short(f('title')) || 'Name the task'
    default: return ''
  }
}
