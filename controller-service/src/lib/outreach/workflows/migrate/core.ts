import { FROM_AI_KEY } from '../expr/from-ai'
import { WAIT_RESUME_EVENTS } from '../node-manifest/wait'
import type { WorkflowNode } from '../types'
import { edge, switchNode, type PortTarget, type Upgrade, type Upgraded } from './index'

// Retired types of the core and Google family → their service node (WORKFLOW_N8N_NODES.md, Migration). Every upgrade keeps the
// node's exits' destinations; one that cannot keep the behaviour returns null and the old node stays, running as an alias.

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const cfg = (n: WorkflowNode): Record<string, unknown> => (isObj(n.config) ? n.config : {})
const text = (v: unknown, max = 2000): string => (typeof v === 'string' ? v.trim().slice(0, max) : '')
const present = (v: unknown): boolean => v !== undefined && v !== null && v !== ''
const omit = (c: Record<string, unknown>, ...keys: string[]): Record<string, unknown> => Object.fromEntries(Object.entries(c).filter(([k]) => !keys.includes(k)))

/** `{{= $fromAI(...) }}`, with a default when the model may leave it out (then it is not a required parameter). */
function fromAI(key: string, description: string, type: 'string' | 'number' | 'boolean' = 'string', fallback?: string): string {
  const clean = description.replace(/['\\]/g, '').replace(/[{}]/g, '').slice(0, 280)
  return `{{= $fromAI('${key}', '${clean}', '${type}'${fallback !== undefined ? `, '${fallback}'` : ''}) }}`
}

/** The agent-tool settings an old tool node carried (filler, time limit, background run) onto its replacement. */
function toolMeta(c: Record<string, unknown>, o: { runtime?: boolean } = {}): Record<string, unknown> {
  return {
    ...(present(c.filler) ? { filler: c.filler } : {}),
    ...(present(c.timeoutSeconds) ? { timeoutSeconds: c.timeoutSeconds } : {}),
    ...(o.runtime && present(c.runtime) ? { runtime: c.runtime } : {}),
  }
}

const same = (type: string, extra: Record<string, unknown> = {}): Upgrade => n => ({ type, config: { ...cfg(n), ...extra } })

// ---- If, Switch, Edit Fields, End ----

/** A saved If has one value, operator and compare-with; it becomes one condition row. */
const logicIf: Upgrade = n => {
  const c = cfg(n)
  if (Array.isArray(c.conditions) || typeof c.conditions === 'string') return null
  return {
    type: 'logic.if',
    config: { ...omit(c, 'value', 'op', 'compare'), conditions: [{ left: c.value ?? '', op: text(c.op, 40) || 'equals', right: c.compare ?? '' }], combinator: 'and' },
  }
}

/** A saved Switch (a value and its cases) says so in `mode`, so the inspector shows it rather than the empty rules. */
const logicSwitch: Upgrade = n => {
  const c = cfg(n)
  if (c.mode !== undefined || (c.value === undefined && c.cases === undefined)) return null
  return { type: 'logic.switch', config: { ...c, mode: 'expression' } }
}

/** Transform data with plain values is Edit Fields; one that reads a JSON source with $.paths stays as it is. */
const dataTransform: Upgrade = n => {
  const c = cfg(n)
  if (text(c.source) || !isObj(c.values)) return null
  if (Object.values(c.values).some(v => typeof v === 'string' && v.trim().startsWith('$'))) return null
  return { type: 'set', config: { mode: 'manual', values: c.values } }
}

const workflowReturn: Upgrade = n => {
  const c = cfg(n)
  return { type: 'end', config: { outcome: text(c.outcome, 80) || 'returned', ...(isObj(c.fields) && Object.keys(c.fields).length ? { result: c.fields } : {}) } }
}

// ---- Wait ----

const WAIT_CARRY = ['timeoutMinutes', 'callingHoursOnly'] as const
const carry = (c: Record<string, unknown>, keys: readonly string[]): Record<string, unknown> => Object.fromEntries(keys.filter(k => present(c[k])).map(k => [k, c[k]]))

/** A Wait with one exit plus the Switch on `resumedBy` that gives every old exit its destination back. */
function waitThenSwitch(n: WorkflowNode, ctx: Parameters<Upgrade>[1], config: Record<string, unknown>, cases: string[], ports: Record<string, PortTarget>): Upgraded {
  const id = ctx.newId(`${n.id}_by`)
  const plain = switchNode(id, n, `{{nodes.${n.id}.resumedBy}}`, cases, 'Resumed by')
  // `mode` is written so a second upgrade pass leaves it alone.
  const sw: WorkflowNode = { ...plain, config: { ...plain.config, mode: 'expression' } }
  const mapped: Record<string, PortTarget> = {}
  for (const [from, port] of Object.entries(ports)) mapped[from] = { node: id, port: typeof port === 'string' ? port : port.port }
  return { type: 'flow.wait', config, ports: mapped, add: { nodes: [sw], edges: [edge(n.id, 'out', id)] } }
}

const delay: Upgrade = n => {
  const c = cfg(n)
  return { type: 'flow.wait', config: { resume: 'interval', amount: present(c.minutes) ? c.minutes : 60, unit: 'minutes', ...carry(c, ['callingHoursOnly']) } }
}

const waitUntil: Upgrade = n => {
  const c = cfg(n)
  if (c.mode === 'date') return { type: 'flow.wait', config: { resume: 'date', ...carry(c, ['date']) } }
  return { type: 'flow.wait', config: { resume: 'time', ...(present(c.time) ? { time: c.time } : {}) } }
}

const businessHours: Upgrade = n => ({ type: 'flow.wait', config: { resume: 'business_hours', ...carry(cfg(n), ['days', 'start', 'end']) } })

const EVENTS = new Set<string>(WAIT_RESUME_EVENTS.map(e => e.value))

/** One event: its two exits (event, timeout) leave the Switch by "default" and "timeout". Approval and sub-workflow results are not events a Wait listens for. */
const waitEvent: Upgrade = (n, ctx) => {
  const c = cfg(n)
  const event = text(c.event, 60)
  if (!EVENTS.has(event)) return null
  return waitThenSwitch(
    n,
    ctx,
    { resume: 'events', events: [event], ...carry(c, ['name', 'timeoutMinutes']) },
    ['timeout'],
    { event: 'default', timeout: 'timeout' }
  )
}

/** Several events: one exit per event, as before, then "timeout". */
const waitAny: Upgrade = (n, ctx) => {
  const c = cfg(n)
  const events = [...new Set(Array.isArray(c.events) ? (c.events as unknown[]).filter((v): v is string => typeof v === 'string' && EVENTS.has(v)) : [])]
  if (!events.length) return null
  const cases = [...events, 'timeout']
  return waitThenSwitch(n, ctx, { resume: 'events', events, ...carry(c, ['name', 'timeoutMinutes']) }, cases, Object.fromEntries(cases.map(p => [p, p])))
}

const waitWebhook: Upgrade = (n, ctx) =>
  waitThenSwitch(n, ctx, { resume: 'webhook', ...carry(cfg(n), ['timeoutMinutes']) }, ['webhook', 'timeout'], { out: 'webhook', timeout: 'timeout' })

// ---- Data ----

const dedupe: Upgrade = n => {
  const c = cfg(n)
  return { type: 'data.remove_duplicates', config: { operation: 'runs', ...carry(c, ['window', 'key']) } }
}

// ---- Google ----

/** Gmail's Label node adds and removes in one; the new ones do one each, so a node that does both stays as it is. */
const gmailLabel: Upgrade = n => {
  const c = cfg(n)
  const list = (v: unknown) => (Array.isArray(v) ? v.filter(x => present(x)) : present(v) ? [v] : [])
  const add = list(c.add)
  const remove = list(c.remove)
  if (add.length && remove.length) return null
  return { type: 'google.gmail', config: { ...omit(c, 'add', 'remove'), resource: 'label', operation: remove.length ? 'remove' : 'add', labels: remove.length ? c.remove : c.add ?? [] } }
}

const gmail = (operation: string): Upgrade => same('google.gmail', { resource: 'message', operation })
const calendar = (operation: string, resource = 'event'): Upgrade => same('google.calendar', { resource, operation })

/** The agent's find-slots tool: the model may name the earliest date; the rest is the node's own setting. */
const toolFindSlots: Upgrade = n => {
  const c = cfg(n)
  return {
    type: 'google.calendar',
    config: {
      ...omit(c, 'filler', 'timeoutSeconds', 'runtime'),
      resource: 'availability',
      operation: 'find_slots',
      from: fromAI('after', 'Earliest date to look from, YYYY-MM-DD. Leave out to start from now.', 'string', ''),
      toolName: 'find_free_slots',
      toolDescription: 'Looks up free times in the calendar for a meeting. Call it when the person wants to book; offer two or three of the results.',
      ...toolMeta(c),
    },
  }
}

/** The agent's booking tool: the model gives the slot's start and the guest's email; the booking checks the slot is still free. */
const toolBook: Upgrade = n => {
  const c = cfg(n)
  return {
    type: 'google.calendar',
    config: {
      resource: 'event',
      operation: 'create',
      ...carry(c, ['connectionId', 'calendarId', 'description', 'durationMinutes', 'timezone', 'calendars']),
      title: text(c.title, 300) || 'Demo call',
      start: fromAI('start', 'The start value of the chosen slot.', 'string'),
      attendees: fromAI('attendee_email', 'The person’s email address, so the invite reaches them. Leave out if they do not want one.', 'string', ''),
      meet: c.meet !== false && c.meet !== 'false',
      sendUpdates: c.notify === 'none' ? 'none' : 'all',
      checkFree: true,
      toolName: 'book_slot',
      toolDescription: 'Books one of the free slots the person chose. Pass the start value exactly as find_free_slots gave it.',
      ...toolMeta(c),
    },
  }
}

/** The agent's email tool: a fixed recipient or subject stays, the rest the model gives. */
const toolSend: Upgrade = n => {
  const c = cfg(n)
  const to = text(c.to, 500)
  const subject = text(c.subject, 500)
  return {
    type: 'google.gmail',
    config: {
      resource: 'message',
      operation: 'send',
      ...carry(c, ['connectionId', 'cc', 'replyTo']),
      to: to || fromAI('to', 'The recipient’s email address.'),
      subject: subject || fromAI('subject', 'The subject line.'),
      body: fromAI('body', 'The email text.'),
      toolName: 'send_email',
      toolDescription: 'Sends an email from the business account, for example a short summary of this call.',
      // The old tool ran in the background unless told otherwise.
      ...toolMeta({ ...c, runtime: c.runtime ?? 'background' }, { runtime: true }),
    },
  }
}

const SECRET_TOKEN = /^\{\{\s*secrets\.([A-Z][A-Z0-9_]*)\s*\}\}$/

/** The key was always a platform secret named in a {{secrets.NAME}} token; a key typed in, or a sheet id read from a secret, stays as the old node. */
const sheetsAppend: Upgrade = n => {
  const c = cfg(n)
  const name = SECRET_TOKEN.exec(text(c.credentials, 200))?.[1]
  if (!name || /\{\{\s*secrets\./.test(text(c.spreadsheetId, 400))) return null
  return { type: 'google.sheets', config: { operation: 'append_row', auth: 'service_account', credentialsSecret: name, ...carry(c, ['spreadsheetId', 'sheet', 'values']) } }
}

// ---- HTTP ----

const METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'])

/**
 * The agent's web-service tool: each name it fills in becomes a $fromAI value, in the query (GET, DELETE) or in a JSON body next to the
 * body already written. A body that is not a JSON object, or a name that is not a plain key, stays as the old node.
 */
const toolHttp: Upgrade = n => {
  const c = cfg(n)
  const method = text(c.method, 10).toUpperCase() || 'GET'
  if (!METHODS.has(method)) return null
  const names = Object.keys(isObj(c.params) ? c.params : {}).map(k => k.trim()).filter(Boolean)
  if (names.some(k => !FROM_AI_KEY.test(k))) return null
  const params = isObj(c.params) ? c.params : {}
  const lookup = new Map(Object.entries(params).map(([k, v]): [string, unknown] => [k.trim(), v]))
  const filled = Object.fromEntries(names.map(k => [k, fromAI(k, text(lookup.get(k), 200) || k)]))
  const base: Record<string, unknown> = {
    ...carry(c, ['connectionId', 'url', 'headers']),
    method,
    ...(text(c.name, 40) ? { toolName: text(c.name, 40) } : {}),
    ...(text(c.description, 500) ? { toolDescription: text(c.description, 500) } : {}),
    ...toolMeta(c, { runtime: true }),
  }
  if (method === 'GET' || method === 'DELETE') return { type: 'http.request', config: { ...base, bodyMode: 'none', query: filled } }
  let written: Record<string, unknown> = {}
  const raw = typeof c.body === 'string' ? c.body.trim() : ''
  if (raw) {
    try {
      const v: unknown = JSON.parse(raw)
      if (!isObj(v)) return null
      written = v
    } catch {
      return null
    }
  }
  return { type: 'http.request', config: { ...base, bodyMode: 'json', json: { ...written, ...filled } } }
}

export const UPGRADES_CORE: Record<string, Upgrade> = {
  // Flow and logic
  'logic.if': logicIf,
  'logic.switch': logicSwitch,
  'data.transform': dataTransform,
  'workflow.return': workflowReturn,
  // Wait
  delay,
  'flow.wait_until': waitUntil,
  'flow.business_hours': businessHours,
  'wait.event': waitEvent,
  'wait.any': waitAny,
  'wait.webhook': waitWebhook,
  // Data: the list nodes keep their config under the n8n names
  'list.filter': same('data.filter'),
  'list.sort': same('data.sort'),
  'list.limit': same('data.limit'),
  'list.dedupe': same('data.remove_duplicates', { operation: 'items' }),
  'list.split_out': same('data.split_out'),
  'list.aggregate': same('data.aggregate'),
  'list.merge': same('data.merge_lists'),
  'list.compare': same('data.compare'),
  'flow.dedupe': dedupe,
  // Google
  'gmail.send': gmail('send'),
  'gmail.reply': gmail('reply'),
  'gmail.get': gmail('get'),
  'gmail.search': gmail('search'),
  'gmail.mark_read': gmail('mark_read'),
  'gmail.label': gmailLabel,
  'calendar.create': calendar('create'),
  'calendar.get': calendar('get'),
  'calendar.update': calendar('update'),
  'calendar.cancel': calendar('delete'),
  'calendar.list': calendar('list'),
  'calendar.find_slots': calendar('find_slots', 'availability'),
  'sheets.append': sheetsAppend,
  'tool.calendar.find_slots': toolFindSlots,
  'tool.calendar.book': toolBook,
  'tool.gmail.send': toolSend,
  // HTTP
  'tool.http': toolHttp,
}
