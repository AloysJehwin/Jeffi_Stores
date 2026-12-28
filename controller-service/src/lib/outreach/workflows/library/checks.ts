import { NON_UTILITY_WA_SLUGS, UTILITY_ONLY_MESSAGE } from '@jeffi/api-contracts/src/wa-utility'
import { FROM_DATA } from '../nodes/consent-answer'
import { evalMath } from '../nodes/math'
import { allowedHostsHelp, secretNames, webhookAllowed, type ChatApp } from '../nodes/connector-hosts'
import { CONDITION_OPS } from '../node-manifest/lists'
import { MESSAGE_ORDERS } from '../node-manifest/messages'
import { attachedAgent } from '../attach'
import { CALL_EXITS, outcomeSlug } from '../node-manifest/voice'
import type { WorkflowNode } from '../types'
import { AI_VOICE_CHECKS } from '../nodes/ai-voice-library'
import type { CheckFn } from './contract'

// Per-type validation rules for config that a field kind cannot express. validate.ts runs CHECKS[type] on each node.

export const empty = (v: unknown): boolean => {
  if (v == null) return true
  if (typeof v === 'string') return v.trim() === ''
  if (Array.isArray(v)) return v.length === 0 || v.every(x => typeof x === 'string' && x.trim() === '')
  if (typeof v === 'object') return Object.keys(v as object).length === 0
  return false
}

export const hasTemplate = (v: unknown) => typeof v === 'string' && /\{\{/.test(v)

const VAR_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,39}$/
const EVENT_NAME = /^[A-Za-z0-9_.-]{1,60}$/
const EVENT_NAME_HELP = 'An event name uses letters, numbers, dots, dashes and underscores'
const TIME = /^([01]?\d|2[0-3]):[0-5]\d$/
const EMAIL = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/
export const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').map(x => x.trim()).filter(Boolean) : [])

interface Helpers {
  err(field: string, message: string): void
  warn(w: { field?: string; message: string }): void
  dupes(list: string[], field: string, ci?: boolean): void
}
type Rule = (n: WorkflowNode, c: Record<string, unknown>, h: Helpers) => void

function run(rule: Rule): CheckFn {
  return n => {
    const out: ReturnType<CheckFn> = []
    const err = (field: string, message: string) => out.push({ level: 'error', field, message })
    const warn = (w: { field?: string; message: string }) => out.push({ level: 'warning', ...w })
    const dupes = (list: string[], field: string, ci = false) => {
      const seen = new Set<string>()
      for (const t of list) {
        const k = ci ? t.toLowerCase() : t
        if (seen.has(k)) err(field, `"${t}" is listed twice`)
        seen.add(k)
      }
    }
    rule(n, n.config ?? {}, { err, warn, dupes })
    return out
  }
}

const httpRequest: Rule = (_n, c, { err }) => {
  const url = c.url
  if (typeof url === 'string' && url.trim() && !hasTemplate(url) && !/^https:\/\//i.test(url.trim())) err('url', 'Only https URLs are allowed')
}

/** Two cases or labels with the same text would share one exit. */
const uniqueList = (key: string): Rule => (_n, c, { err }) => {
  const list = c[key]
  if (!Array.isArray(list)) return
  const seen = new Set<string>()
  for (const x of list) {
    const t = typeof x === 'string' ? x.trim() : ''
    if (t && seen.has(t)) err(key, `"${t}" is listed twice`)
    seen.add(t)
  }
}

const agentRouter: Rule = (_n, c, { err, warn, dupes }) => {
  const a = strings(c.agents)
  dupes(a, 'agents')
  if (a.length > 8) err('agents', 'A supervisor picks from up to 8 agents')
  if (a.length === 1) warn({ field: 'agents', message: 'One agent leaves nothing to choose; use an AI agent node' })
}

const agentTeam: Rule = (_n, c, { err, warn, dupes }) => {
  const a = strings(c.agents)
  dupes(a, 'agents')
  if (a.length > 5) err('agents', 'A team has up to 5 agents')
  if (a.length === 1) warn({ field: 'agents', message: 'A team of one: use an AI agent node' })
}

const whatsappButtons: Rule = (_n, c, { err, dupes }) => {
  const b = strings(c.buttons)
  if (b.length > 3) err('buttons', 'WhatsApp allows up to 3 buttons')
  if (b.some(x => x.length > 20)) err('buttons', 'A button label is at most 20 characters')
  dupes(b, 'buttons', true)
  if (typeof c.body === 'string' && c.body.length > 1024) err('body', 'The question is at most 1024 characters')
}

const whatsappAsk: Rule = (_n, c, { err, warn, dupes }) => {
  const kind = c.answerType === 'buttons' || c.answerType === 'list' ? c.answerType : 'free'
  const o = strings(c.options)
  if (kind === 'buttons' && o.length > 3) err('options', 'WhatsApp allows up to 3 buttons')
  if (kind === 'buttons' && o.some(x => x.length > 20)) err('options', 'A button label is at most 20 characters')
  if (kind === 'list' && o.length > 10) err('options', 'A WhatsApp list has up to 10 rows')
  if (kind === 'list' && o.some(x => x.length > 24)) err('options', 'A list row is at most 24 characters')
  if (kind === 'list' && typeof c.listButton === 'string' && c.listButton.trim().length > 20) err('listButton', 'The list button is at most 20 characters')
  if (kind !== 'free') dupes(o, 'options', true)
  if (typeof c.question === 'string' && c.question.length > 1024) err('question', 'The question is at most 1024 characters')
  utility(c, 'template', err)
  if (empty(c.template)) {
    if (c.templateAsks === true) err('template', '"The template asks the question" needs a template')
    else warn({ field: 'template', message: 'No template: when the person has not written in the last 24 hours WhatsApp does not let the question go, and the step takes "failed". Pick an approved template to open the chat.' })
  }
  const wait = Number(c.timeoutMinutes ?? 1440)
  const remind = Number(c.remindAfterMinutes ?? 0)
  if (remind > 0 && Number.isFinite(wait) && remind >= wait) err('remindAfterMinutes', 'The reminder has to come before the wait ends')
}

const whatsappMedia: Rule = (_n, c, { err }) => {
  const u = c.url
  if (typeof u === 'string' && u.trim() && !hasTemplate(u) && !/^https:\/\//i.test(u.trim())) err('url', 'Only https links are allowed')
}

const flowSplit: Rule = (_n, c, { err }) => {
  const p = c.percent
  if (p !== undefined && p !== '' && (!Number.isFinite(Number(p)) || Number(p) < 0 || Number(p) > 100)) err('percent', 'Percent must be between 0 and 100')
}

const flowWaitUntil: Rule = (_n, c, { err }) => {
  if (c.mode === 'date') {
    if (empty(c.date)) err('date', 'Date and time is required')
  } else if (typeof c.time === 'string' && c.time.trim() && !/^([01]?\d|2[0-3]):[0-5]\d$/.test(c.time.trim())) err('time', 'Time of day must look like 09:30')
}

const emailSend: Rule = (_n, c, { err }) => {
  const to = c.to
  if (typeof to === 'string' && to.trim() && !hasTemplate(to) && !EMAIL.test(to.trim())) err('to', 'That is not an email address')
}

// Marketing and OTP templates are refused when a workflow sends them (nodes/library-send.ts).
const utility = (c: Record<string, unknown>, key: string, err: Helpers['err']) => {
  const slug = typeof c[key] === 'string' ? (c[key] as string).trim() : ''
  if (NON_UTILITY_WA_SLUGS.includes(slug)) err(key, UTILITY_ONLY_MESSAGE)
}

const whatsappTemplate: Rule = (_n, c, { err }) => utility(c, 'template', err)

const whatsappNode: Rule = (n, c, h) => {
  if (c.operation === 'send_template') whatsappTemplate(n, c, h)
}

const checkoutLink: Rule = (_n, c, { err }) => {
  if (c.via === 'whatsapp') err('via', `${UTILITY_ONLY_MESSAGE}: send the cart link by SMS`)
}

const messageSend: Rule = (_n, c, { err, warn }) => {
  const o = c.order
  const order = o === undefined || o === '' ? ['whatsapp', 'sms', 'email'] : typeof o === 'string' && (MESSAGE_ORDERS as readonly string[]).includes(o.trim()) ? o.trim().split(',') : null
  if (!order) return err('order', 'Pick one of the listed channel orders')
  if (order.includes('whatsapp')) utility(c, 'waTemplate', err)
  if (order.includes('sms') && empty(c.smsTemplate)) warn({ field: 'smsTemplate', message: 'SMS is in the order but has no SMS template, so it is skipped' })
  if (order.includes('email') && empty(c.email)) warn({ field: 'email', message: 'Email is in the order but has no email address, so it is skipped' })
  if (typeof c.email === 'string' && c.email.trim() && !hasTemplate(c.email) && !EMAIL.test(c.email.trim())) err('email', 'That is not an email address')
}

const humanApproval: Rule = (_n, c, { err }) => {
  const a = c.approvals
  if (a !== undefined && a !== '' && (!Number.isFinite(Number(a)) || Number(a) < 1 || Number(a) > 5)) err('approvals', 'Approvals needed is 1 to 5')
}

const aiExtract: Rule = (_n, c, { err, dupes }) => {
  const f = strings(c.fields)
  if (f.some(x => !VAR_NAME.test(x))) err('fields', 'Field names use letters, numbers and underscores, like order_number')
  if (f.length > 12) err('fields', 'Extract up to 12 fields')
  dupes(f, 'fields')
}

const dataTransform: Rule = (_n, c, { err }) => {
  const v = c.values
  if (v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).some(k => !VAR_NAME.test(k.trim()))) err('values', 'Names use letters, numbers and underscores')
}

const dataDate: Rule = (_n, c, { err }) => {
  if (typeof c.name === 'string' && c.name.trim() && !VAR_NAME.test(c.name.trim())) err('name', 'Use letters, numbers and underscores')
}

const contactTag: Rule = (_n, c, { err }) => {
  if (strings(c.tags).length > 10) err('tags', 'Up to 10 tags at a time')
}

const contactConsent: Rule = (_n, c, { err }) => {
  if (!empty(c.consent) && !(typeof c.consent === 'string' && FROM_DATA.test(c.consent))) err('consent', 'Read the answer from the run, e.g. {{input.whatsapp_opt_in}}: a fixed yes would opt everyone in')
}

const waitEvent: Rule = (_n, c, { err }) => {
  if (c.event === 'custom' && empty(c.name)) err('name', 'A custom event needs a name')
  else if (typeof c.name === 'string' && c.name.trim() && !hasTemplate(c.name) && !EVENT_NAME.test(c.name.trim())) err('name', EVENT_NAME_HELP)
}

const waitAny: Rule = (_n, c, { err, warn }) => {
  const e = strings(c.events)
  if (Array.isArray(c.events) && e.length === 0) err('events', 'Pick at least one event')
  if (e.length > 6) err('events', 'Wait for up to 6 events at once')
  if (e.includes('custom') && empty(c.name)) err('name', 'A custom event needs a name')
  else if (typeof c.name === 'string' && c.name.trim() && !hasTemplate(c.name) && !EVENT_NAME.test(c.name.trim())) err('name', EVENT_NAME_HELP)
  if (e.length === 1) warn({ field: 'events', message: 'One event is the same as a Wait for event node' })
}

const eventEmit: Rule = (_n, c, { err }) => {
  if (typeof c.name === 'string' && c.name.trim() && !hasTemplate(c.name) && !EVENT_NAME.test(c.name.trim())) err('name', EVENT_NAME_HELP)
}

const listFilterFind: Rule = (_n, c, { err }) => {
  const rows = c.conditions
  if (Array.isArray(rows)) {
    if (rows.length === 0) err('conditions', 'Add at least one condition')
    else if (rows.some(r => !r || typeof r !== 'object' || !CONDITION_OPS.some(o => o.value === (r as { op?: unknown }).op))) err('conditions', 'Each condition needs an operator')
    else if (rows.some(r => typeof (r as { field?: unknown }).field !== 'string' || !(r as { field: string }).field.trim())) err('conditions', 'Each condition needs a field')
  }
}

const flowForEachRun: Rule = (_n, c, { err }) => {
  const p = c.perMinute
  if (p !== undefined && p !== '' && !hasTemplate(p) && (!Number.isFinite(Number(p)) || Number(p) < 1 || Number(p) > 600)) err('perMinute', 'Runs a minute is 1 to 600')
  if (typeof c.phoneField === 'string' && hasTemplate(c.phoneField)) err('phoneField', 'Give a path into each item, like customer.phone, not a template')
}

const flowDedupe: Rule = (_n, c, { err }) => {
  if (typeof c.key === 'string' && c.key.length > 200) err('key', 'The key is at most 200 characters')
}

const flowBusinessHours: Rule = (_n, c, { err, dupes }) => {
  const t = (v: unknown) => (typeof v === 'string' && TIME.test(v.trim()) ? Number(v.trim().split(':')[0]) * 60 + Number(v.trim().split(':')[1]) : null)
  const start = typeof c.start === 'string' && c.start.trim() ? t(c.start) : 600
  const end = typeof c.end === 'string' && c.end.trim() ? t(c.end) : 1140
  if (start === null) err('start', 'Opening time must look like 09:30')
  if (end === null) err('end', 'Closing time must look like 18:00')
  if (start !== null && end !== null && end <= start) err('end', 'Closing time must be later than the opening time')
  if (Array.isArray(c.days) && strings(c.days).length === 0) err('days', 'Pick at least one day')
  dupes(strings(c.days), 'days')
}

const dataMath: Rule = (_n, c, { err }) => {
  if (typeof c.name === 'string' && c.name.trim() && !VAR_NAME.test(c.name.trim())) err('name', 'Use letters, numbers and underscores')
  const x = c.expression
  if (typeof x === 'string' && x.trim() && !hasTemplate(x)) {
    const r = evalMath(x)
    if (!r.ok) err('expression', `That is not a sum: ${r.error.replace(/_/g, ' ')}`)
  }
  if (c.decimals !== undefined && c.decimals !== '' && (!Number.isInteger(Number(c.decimals)) || Number(c.decimals) > 10)) err('decimals', 'Round to a whole number of decimals, up to 10')
}

const dataRandom: Rule = (_n, c, { err }) => {
  if (typeof c.name === 'string' && c.name.trim() && !VAR_NAME.test(c.name.trim())) err('name', 'Use letters, numbers and underscores')
  if (c.mode === 'integer') {
    const lo = c.min === undefined || c.min === '' ? 1 : Number(c.min)
    const hi = c.max === undefined || c.max === '' ? 100 : Number(c.max)
    if (!Number.isInteger(lo) || !Number.isInteger(hi)) err('min', 'The range uses whole numbers')
    else if (hi < lo) err('max', 'To must not be below From')
  } else {
    if (strings(c.values).length === 0) err('values', 'Add at least one value to pick from')
    if (strings(c.values).length > 50) err('values', 'Up to 50 values')
  }
}

const dataJson: Rule = (_n, c, { err }) => {
  if (typeof c.name === 'string' && c.name.trim() && !VAR_NAME.test(c.name.trim())) err('name', 'Use letters, numbers and underscores')
  if (c.mode === 'stringify') {
    if (empty(c.variable)) err('variable', 'Name the run value to turn into JSON')
  } else if (empty(c.source)) err('source', 'The JSON text is required')
}

const aiScore: Rule = (_n, c, { err }) => {
  const hot = c.hot === undefined || c.hot === '' ? 70 : Number(c.hot)
  const warm = c.warm === undefined || c.warm === '' ? 40 : Number(c.warm)
  if (!Number.isFinite(hot) || hot < 0 || hot > 100) err('hot', 'Hot from is 0 to 100')
  else if (!Number.isFinite(warm) || warm < 0 || warm > 100) err('warm', 'Warm from is 0 to 100')
  else if (warm >= hot) err('warm', 'Warm must start below hot')
  if (typeof c.name === 'string' && c.name.trim() && !VAR_NAME.test(c.name.trim())) err('name', 'Use letters, numbers and underscores')
}

const aiAnswer: Rule = (_n, c, { err }) => {
  const m = c.minConfidence
  if (m !== undefined && m !== '' && (!Number.isFinite(Number(m)) || Number(m) < 0 || Number(m) > 100)) err('minConfidence', 'Confidence is 0 to 100')
}

const storeName: Rule = (_n, c, { err }) => {
  if (typeof c.name === 'string' && c.name.trim() && !VAR_NAME.test(c.name.trim())) err('name', 'Use letters, numbers and underscores')
}

const storeProductSearch: Rule = (n, c, h) => {
  storeName(n, c, h)
  const l = c.limit
  if (l !== undefined && l !== '' && (!Number.isInteger(Number(l)) || Number(l) < 1 || Number(l) > 8)) h.err('limit', 'Products is 1 to 8')
}

/** A chat webhook: a {{secrets.NAME}} reference is right; a literal URL must be on the app's host and should move to a secret. */
const chatWebhook = (app: ChatApp, secret: string): Rule => (_n, c, { err, warn }) => {
  const v = c.webhook
  if (typeof v !== 'string' || !v.trim()) return
  const url = v.trim()
  if (secretNames(url).length) return
  if (hasTemplate(url)) err('webhook', `Use {{secrets.${secret}}} or the app's own URL, not a run value`)
  else if (!webhookAllowed(app, url)) err('webhook', `The webhook must be an https URL on ${allowedHostsHelp(app)}`)
  else warn({ field: 'webhook', message: `A webhook URL pasted here is stored in the workflow; use a platform secret instead: {{secrets.${secret}}}` })
}

const telegramMessage: Rule = (_n, c, { warn }) => {
  const t = c.botToken
  if (typeof t === 'string' && t.trim() && !secretNames(t).length) warn({ field: 'botToken', message: 'A bot token pasted here is stored in the workflow; use a platform secret instead: {{secrets.TELEGRAM_BOT_TOKEN}}' })
}

const sheetsAppend: Rule = (_n, c, { err, warn }) => {
  const k = c.credentials
  if (typeof k === 'string' && k.trim() && !secretNames(k).length) warn({ field: 'credentials', message: 'A key pasted here is stored in the workflow; use a platform secret instead: {{secrets.GOOGLE_SERVICE_ACCOUNT_JSON}}' })
  const id = c.spreadsheetId
  if (typeof id === 'string' && id.trim() && !hasTemplate(id) && !/^[A-Za-z0-9_-]{8,100}$/.test(id.trim())) err('spreadsheetId', 'That is not a spreadsheet ID: use the part of its URL between /d/ and /edit')
  if (empty(c.values)) err('values', 'Add at least one column to append')
}

/** Working hours and slot length of a free-slot search, when they are typed in rather than templated. */
const freeSlots: Rule = (_n, c, { err }) => {
  const mins = (v: unknown) => (typeof v === 'string' && TIME.test(v.trim()) ? Number(v.trim().split(':')[0]) * 60 + Number(v.trim().split(':')[1]) : null)
  for (const k of ['workStart', 'workEnd']) {
    const v = c[k]
    if (typeof v === 'string' && v.trim() && !hasTemplate(v) && mins(v) === null) err(k, 'Use a time like 09:00')
  }
  const a = mins(c.workStart)
  const b = mins(c.workEnd)
  if (a !== null && b !== null && b <= a) err('workEnd', 'Work must end after it starts')
  const n = c.slotMinutes
  if (typeof n === 'number' && (n < 5 || n > 480)) err('slotMinutes', 'A slot is 5 to 480 minutes')
}

/** A recipient typed in must be an address (or several, separated by commas). */
const gmailSend: Rule = (_n, c, { err }) => {
  for (const k of ['to', 'cc', 'bcc']) {
    const v = c[k]
    if (typeof v !== 'string' || !v.trim() || hasTemplate(v)) continue
    for (const part of v.split(/[,;\n]+/).map(x => x.trim()).filter(Boolean)) {
      const addr = /<([^<>]+)>\s*$/.exec(part)?.[1] ?? part
      if (!EMAIL.test(addr.trim())) err(k, `"${part.slice(0, 40)}" is not an email address`)
    }
  }
}

/** A call needs an AI Agent (attached, or an older call's own), and outcome exits must make valid, distinct codes. */
const callPlace: CheckFn = (n, graph) => {
  const out: ReturnType<CheckFn> = []
  const err = (field: string, message: string) => out.push({ level: 'error', field, message })
  if (empty(n.config?.skillId) && !attachedAgent(graph, n.id)) out.push({ level: 'error', message: 'Attach an AI Agent to this call' })
  if (n.config?.exits !== 'outcomes') return out
  const list = strings(n.config.outcomes)
  if (list.length === 0) err('outcomes', 'Add at least one outcome')
  for (const label of list) {
    const slug = outcomeSlug(label)
    if (!slug) err('outcomes', `The outcome "${label}" needs letters or numbers`)
    else if ((CALL_EXITS as readonly string[]).includes(slug)) err('outcomes', `"${label}" is already an exit of every call`)
  }
  return out
}

const named = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')

/** A mid-call wait hears only events a "Raise a call event" tool of this workflow raises. */
const waitCallEvent: CheckFn = (n, graph) => {
  const name = named(n.config?.name)
  if (hasTemplate(name)) return []
  const tools = graph.nodes.filter(t => t.type === 'tool.event' && !t.disabled).map(t => named(t.config?.name))
  if (!tools.length) return [{ level: 'warning', message: 'No call in this workflow can raise an event: attach a "Raise a call event" tool to its agent' }]
  if (name && !tools.includes(name)) return [{ level: 'warning', field: 'name', message: `No "Raise a call event" tool here is called "${name}"` }]
  return []
}

/** An event nobody waits for does nothing. */
const toolEvent: CheckFn = (n, graph) => {
  const name = named(n.config?.name)
  const heard = graph.nodes.some(w => w.type === 'wait.call_event' && !w.disabled && (!named(w.config?.name) || named(w.config?.name) === name || hasTemplate(w.config?.name)))
  return name && !heard ? [{ level: 'warning', field: 'name', message: 'Nothing waits for this event: add a "When the call raises an event" node with this name' }] : []
}

const callCallback: Rule = (_n, c, { err }) => {
  const v = c.at
  if (typeof v === 'string' && v.trim() && !hasTemplate(v) && Number.isNaN(Date.parse(v.trim()))) err('at', 'Use an ISO time like 2026-12-08T17:00:00+05:30, or an expression')
}

// n8n Webhook nodes: two on one method and path would shadow each other (an empty path answers on the node id).
const hookKey = (n: WorkflowNode) => `${String(n.config?.httpMethod ?? 'GET').toUpperCase()} ${String(n.config?.path ?? '').trim().replace(/^\/+|\/+$/g, '') || n.id}`
const coreWebhook: CheckFn = (node, graph) => {
  const key = hookKey(node)
  const first = graph.nodes.find(n => n.type === node.type && !n.disabled && hookKey(n) === key)
  return first && first.id !== node.id ? [{ level: 'error', field: 'path', message: `Another Webhook node already listens on ${key}` }] : []
}

// As n8n: a Form page or ending only works after "On form submission" (the browser it leads on comes from there).
const coreForm: CheckFn = (_node, graph) =>
  graph.nodes.some(n => n.type === 'core.formTrigger' && !n.disabled) ? [] : [{ level: 'error', field: 'operation', message: 'A Form node needs an "On form submission" trigger in the workflow' }]

export const CHECKS: Record<string, CheckFn> = {
  'core.webhook': coreWebhook,
  'core.form': coreForm,
  'wait.call_event': waitCallEvent,
  'tool.event': toolEvent,
  'call.callback': run(callCallback),
  'call.place': callPlace,
  'call.answer': callPlace,
  'http.request': run(httpRequest),
  'slack.message': run(chatWebhook('slack', 'SLACK_WEBHOOK_URL')),
  'discord.message': run(chatWebhook('discord', 'DISCORD_WEBHOOK_URL')),
  'teams.message': run(chatWebhook('teams', 'TEAMS_WEBHOOK_URL')),
  'telegram.message': run(telegramMessage),
  'sheets.append': run(sheetsAppend),
  'gmail.send': run(gmailSend),
  'calendar.find_slots': run(freeSlots),
  'tool.calendar.find_slots': run(freeSlots),
  'logic.switch': run(uniqueList('cases')),
  'ai.classify': run(uniqueList('labels')),
  'agent.router': run(agentRouter),
  'agent.team': run(agentTeam),
  'whatsapp.buttons': run(whatsappButtons),
  'whatsapp.ask': run(whatsappAsk),
  'whatsapp.media': run(whatsappMedia),
  'flow.split': run(flowSplit),
  'flow.wait_until': run(flowWaitUntil),
  'email.send': run(emailSend),
  send_email: run(emailSend),
  whatsapp: run(whatsappNode),
  'message.send': run(messageSend),
  'whatsapp.template': run(whatsappTemplate),
  'store.checkout_link': run(checkoutLink),
  'human.approval': run(humanApproval),
  'ai.extract': run(aiExtract),
  'data.transform': run(dataTransform),
  'data.date': run(dataDate),
  'contact.tag': run(contactTag),
  'contact.consent': run(contactConsent),
  'wait.event': run(waitEvent),
  'wait.any': run(waitAny),
  'event.emit': run(eventEmit),
  'list.filter': run(listFilterFind),
  'list.find': run(listFilterFind),
  'flow.for_each_run': run(flowForEachRun),
  'flow.dedupe': run(flowDedupe),
  'flow.business_hours': run(flowBusinessHours),
  'data.math': run(dataMath),
  'data.random': run(dataRandom),
  'data.json': run(dataJson),
  'ai.score': run(aiScore),
  'ai.answer': run(aiAnswer),
  'store.track_shipment': run(storeName),
  'store.product_search': run(storeProductSearch),
  ...AI_VOICE_CHECKS,
}
