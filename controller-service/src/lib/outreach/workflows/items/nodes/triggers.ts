// Executors for the n8n trigger nodes (node-manifest/core-triggers.ts). They turn ctx.run.context.trigger.data into the first item.

import { DateTime } from 'luxon'
import { NodeError } from '../errors'
import type { Item, ItemsContext, ItemsNodeExecutor } from '../types'
import { isPlainObject } from '../util'

const triggerData = (ctx: ItemsContext): Record<string, unknown> => ctx.run.context?.trigger?.data ?? {}
const one = (json: Record<string, unknown>): { kind: 'output'; outputs: Item[][] } => ({ kind: 'output', outputs: [[{ json }]] })

const manualTrigger: ItemsNodeExecutor = {
  async run() {
    return one({})
  },
}

// ---- Schedule ----

const ordinal = (n: number): string => {
  const v = n % 100
  if (v >= 11 && v <= 13) return `${n}th`
  return `${n}${({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'}`
}

/** n8n's Schedule Trigger output for a moment in a time zone. */
export function scheduleOutput(at: DateTime, zone: string): Record<string, unknown> {
  const dt = at.setZone(zone).setLocale('en-US')
  return {
    timestamp: dt.toISO(),
    'Readable date': `${dt.toFormat('MMMM')} ${ordinal(dt.day)} ${dt.toFormat('yyyy')}, ${dt.toFormat('h:mm:ss a').toLowerCase()}`,
    'Readable time': dt.toFormat('h:mm:ss a').toLowerCase(),
    'Day of week': dt.toFormat('cccc'),
    Year: dt.toFormat('yyyy'),
    Month: dt.toFormat('MMMM'),
    'Day of month': dt.toFormat('dd'),
    Hour: dt.toFormat('HH'),
    Minute: dt.toFormat('mm'),
    Second: dt.toFormat('ss'),
    Timezone: `${zone} (UTC${dt.toFormat('ZZ')})`,
  }
}

const scheduleTrigger: ItemsNodeExecutor = {
  async run(ctx) {
    const ts = triggerData(ctx).timestamp
    let at = typeof ts === 'string' ? DateTime.fromISO(ts, { setZone: true }) : ts instanceof Date ? DateTime.fromJSDate(ts) : DateTime.fromJSDate(ctx.now)
    if (!at.isValid) at = DateTime.fromJSDate(ctx.now)
    return one(scheduleOutput(at, ctx.workflow.timezone))
  },
}

const clampInt = (v: unknown, min: number, max: number, def: number): number => {
  const n = Math.floor(Number(v))
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def
}

/**
 * The cron strings (5 fields, 6 with seconds first) for a Schedule Trigger's rule ({ interval: rows } or the rows). Intervals that cron cannot
 * express (every 2 weeks, every 90 minutes) are rounded to the nearest form that it can.
 */
export function scheduleRulesToCron(rule: unknown): string[] {
  const rows = (Array.isArray(rule) ? rule : isPlainObject(rule) && Array.isArray(rule.interval) ? rule.interval : []) as Record<string, unknown>[]
  if (!rows.length) return ['0 0 * * *']
  const out: string[] = []
  for (const row of rows) {
    const field = String(row?.field ?? 'days')
    const minute = clampInt(row.triggerAtMinute, 0, 59, 0)
    const hour = clampInt(row.triggerAtHour, 0, 23, 0)
    const n = (key: string) => Math.max(1, Math.floor(Number(row[key]) || 1))
    const step = (v: number) => (v === 1 ? '*' : `*/${v}`)
    switch (field) {
      case 'seconds': {
        const s = n('secondsInterval')
        out.push(s >= 60 ? `0 ${step(Math.floor(s / 60))} * * * *` : `${step(s)} * * * * *`)
        break
      }
      case 'minutes': {
        const m = n('minutesInterval')
        out.push(m >= 60 ? `0 ${step(Math.min(23, Math.floor(m / 60)))} * * *` : `${step(m)} * * * *`)
        break
      }
      case 'hours': {
        const h = n('hoursInterval')
        out.push(h >= 24 ? `${minute} 0 ${step(Math.floor(h / 24))} * *` : `${minute} ${step(h)} * * *`)
        break
      }
      case 'days':
        out.push(`${minute} ${hour} ${step(n('daysInterval'))} * *`)
        break
      case 'weeks': {
        const days = (Array.isArray(row.triggerAtDay) ? row.triggerAtDay : [row.triggerAtDay ?? 0]).map(d => clampInt(d, 0, 6, 0))
        out.push(`${minute} ${hour} * * ${[...new Set(days)].sort((a, b) => a - b).join(',')}`)
        break
      }
      case 'months':
        out.push(`${minute} ${hour} ${clampInt(row.triggerAtDayOfMonth, 1, 31, 1)} ${step(n('monthsInterval'))} *`)
        break
      case 'cronExpression': {
        const e = String(row.expression ?? '').trim()
        if (e) out.push(e)
        break
      }
    }
  }
  return out
}

// ---- Webhook, form ----

const webhookTrigger: ItemsNodeExecutor = {
  async run(ctx) {
    const d = triggerData(ctx)
    const json: Record<string, unknown> = { headers: d.headers ?? {}, params: d.params ?? {}, query: d.query ?? {}, body: d.body ?? {} }
    if (d.webhookUrl !== undefined) json.webhookUrl = d.webhookUrl
    if (d.executionMode !== undefined) json.executionMode = d.executionMode
    return one(json)
  },
}

const formTrigger: ItemsNodeExecutor = {
  async run(ctx) {
    const { __binary, ...d } = { ...triggerData(ctx) } as Record<string, unknown>
    const rows = (ctx.rawParam('formFields', { values: [] }) as { values?: Record<string, unknown>[] } | undefined)?.values ?? []
    for (const f of rows) {
      const name = f.fieldType === 'hiddenField' ? String(f.fieldName ?? '') : String(f.fieldLabel ?? '')
      if (!name || !(name in d)) continue
      if (f.fieldType === 'number' && typeof d[name] === 'string' && d[name] !== '' && Number.isFinite(Number(d[name]))) d[name] = Number(d[name])
    }
    d.submittedAt ??= ctx.now.toISOString()
    d.formMode ??= ctx.test ? 'test' : 'production'
    // Uploaded files come as binary fields, like n8n's.
    if (isPlainObject(__binary) && Object.keys(__binary).length) return { kind: 'output', outputs: [[{ json: d, binary: __binary as Item['binary'] }]] }
    return one(d)
  },
}

// ---- Execute Workflow Trigger ----

type InputType = 'any' | 'string' | 'number' | 'boolean' | 'array' | 'object'

function convertInput(name: string, type: InputType, v: unknown): unknown {
  if (v === undefined || v === null || type === 'any') return v === undefined ? null : v
  switch (type) {
    case 'string':
      return typeof v === 'string' ? v : typeof v === 'object' ? JSON.stringify(v) : String(v)
    case 'number': {
      const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN
      if (Number.isNaN(n)) throw new NodeError(`Input "${name}" is not a number`, { description: `Got ${JSON.stringify(v)}.` })
      return n
    }
    case 'boolean': {
      if (typeof v === 'boolean') return v
      const s = String(v).trim().toLowerCase()
      if (s === 'true' || s === '1') return true
      if (s === 'false' || s === '0') return false
      throw new NodeError(`Input "${name}" is not a boolean`, { description: `Got ${JSON.stringify(v)}.` })
    }
    case 'array':
    case 'object': {
      let val = v
      if (typeof v === 'string') {
        try {
          val = JSON.parse(v)
        } catch {
          /* checked below */
        }
      }
      if (type === 'array' ? !Array.isArray(val) : !isPlainObject(val)) throw new NodeError(`Input "${name}" is not ${type === 'array' ? 'an array' : 'an object'}`, { description: `Got ${JSON.stringify(v)}.` })
      return val
    }
  }
}

const typeOfExample = (v: unknown): InputType => (Array.isArray(v) ? 'array' : v !== null && typeof v === 'object' ? 'object' : typeof v === 'number' ? 'number' : typeof v === 'boolean' ? 'boolean' : typeof v === 'string' ? 'string' : 'any')

const executeWorkflowTrigger: ItemsNodeExecutor = {
  async run(ctx) {
    const d = triggerData(ctx)
    // A parent run hands over item JSON (items/child.ts); a full item ({ json, binary }) is kept as it is.
    const asItem = (x: unknown): Item => (isPlainObject(x) && isPlainObject(x.json) && Object.keys(x).every(k => k === 'json' || k === 'binary' || k === 'pairedItem') ? (x as unknown as Item) : { json: isPlainObject(x) ? x : { data: x } })
    const given: Item[] = Array.isArray(d.items) ? d.items.map(asItem) : [{ json: d }]
    const source = ctx.param<string>('inputSource', 0, 'workflowInputs')
    if (source === 'passthrough') return { kind: 'output', outputs: [given.map((it, i) => ({ ...it, pairedItem: { item: i } }))] }
    let declared: { name: string; type: InputType }[]
    if (source === 'jsonExample') {
      const raw = ctx.param<unknown>('jsonExample', 0, {})
      let ex: unknown = raw
      if (typeof raw === 'string') {
        try {
          ex = JSON.parse(raw)
        } catch {
          throw new NodeError('"JSON Example" is not valid JSON')
        }
      }
      declared = isPlainObject(ex) ? Object.entries(ex).map(([name, v]) => ({ name, type: typeOfExample(v) })) : []
    } else {
      declared = (ctx.param<{ name?: string; type?: string }[]>('workflowInputs.values', 0, []) ?? []).filter(r => r?.name).map(r => ({ name: String(r.name), type: (r.type ?? 'string') as InputType }))
    }
    const items = given.map((it, i): Item => {
      const json: Record<string, unknown> = {}
      for (const f of declared) {
        try {
          json[f.name] = convertInput(f.name, f.type, it.json?.[f.name])
        } catch (e) {
          if (e instanceof NodeError) e.itemIndex = i
          throw e
        }
      }
      return { json, ...(it.binary ? { binary: it.binary } : {}), pairedItem: { item: i } }
    })
    return { kind: 'output', outputs: [items] }
  },
}

const errorTrigger: ItemsNodeExecutor = {
  async run(ctx) {
    return one({ ...triggerData(ctx) })
  },
}

/** n8n poll times (RSS Feed Trigger and other polling triggers) as 5-field crons. */
export function pollTimesToCron(pollTimes: unknown): string[] {
  const rows = (pollTimes as { item?: unknown } | undefined)?.item
  const out: string[] = []
  for (const p of (Array.isArray(rows) ? rows : []) as Record<string, unknown>[]) {
    const m = clampInt(p?.minute, 0, 59, 0)
    const h = clampInt(p?.hour, 0, 23, 14)
    switch (p?.mode) {
      case 'everyMinute':
        out.push('* * * * *')
        break
      case 'everyHour':
        out.push(`${m} * * * *`)
        break
      case 'everyDay':
        out.push(`${m} ${h} * * *`)
        break
      case 'everyWeek':
        out.push(`${m} ${h} * * ${clampInt(p.weekday, 0, 6, 1)}`)
        break
      case 'everyMonth':
        out.push(`${m} ${h} ${clampInt(p.dayOfMonth, 1, 31, 1)} * *`)
        break
      case 'everyX': {
        const v = clampInt(p.value, 1, 1000, 2)
        if (p.unit === 'minutes') out.push(v >= 60 ? `0 */${Math.min(23, Math.floor(v / 60))} * * *` : `*/${v} * * * *`)
        else out.push(`0 */${Math.min(23, v)} * * *`)
        break
      }
      case 'custom':
        if (typeof p.cronExpression === 'string' && p.cronExpression.trim()) out.push(p.cronExpression.trim())
        break
    }
  }
  return out
}

/** The feed URL as stored: a leading "=" marks an n8n expression with nothing to evaluate. */
export const feedUrlOf = (raw: unknown): string => String(raw ?? '').replace(/^=(?!.*\{\{)/, '').trim()

// A poll hands over the new entries as `items`; run by hand (Execute step, a test run) it shows the newest entry, as n8n does.
const rssFeedReadTrigger: ItemsNodeExecutor = {
  async run(ctx) {
    const d = triggerData(ctx)
    if (Array.isArray(d.items)) return { kind: 'output', outputs: [d.items.filter(isPlainObject).map(json => ({ json: json as Record<string, unknown> }))] }
    const { fetchFeed } = await import('./core')
    const entries = await fetchFeed(o => ctx.helpers.httpRequest(o), feedUrlOf(ctx.param('feedUrl', 0, '')))
    return { kind: 'output', outputs: [entries.slice(0, 1).map(json => ({ json }))] }
  },
}

// The message the chat sent ({ sessionId, action, chatInput }); run by hand with no message, it says where to type one.
const chatTrigger: ItemsNodeExecutor = {
  async run(ctx) {
    const d = triggerData(ctx)
    if (typeof d.chatInput !== 'string') throw new NodeError('Send a message in the chat', { description: 'Open the chat under the canvas and type a message: the workflow runs from this trigger with it.' })
    return one({ sessionId: String(d.sessionId ?? ''), action: String(d.action ?? 'sendMessage'), chatInput: d.chatInput })
  },
}

export const TRIGGER_EXECUTORS: Record<string, ItemsNodeExecutor> = {
  'core.manualTrigger': manualTrigger,
  'core.scheduleTrigger': scheduleTrigger,
  'core.webhook': webhookTrigger,
  'core.formTrigger': formTrigger,
  'core.executeWorkflowTrigger': executeWorkflowTrigger,
  'core.errorTrigger': errorTrigger,
  'core.rssFeedReadTrigger': rssFeedReadTrigger,
  'core.chatTrigger': chatTrigger,
}
