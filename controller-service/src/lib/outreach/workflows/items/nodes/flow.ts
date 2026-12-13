// Executors for the n8n flow nodes (node-manifest/core-flow.ts).

import { createHmac } from 'node:crypto'
import { DateTime } from 'luxon'
import { NodeError } from '../errors'
import { evaluateFilter, type FilterValue } from '../filter'
import type { Item, ItemsContext, ItemsNodeExecutor, ItemsResult } from '../types'
import { deepMerge, derive, getPath, isPlainObject, keyOf } from '../util'

const none = (outputs: Item[][]): ItemsResult => ({ kind: 'output', outputs })
const input0 = (ctx: ItemsContext): Item[] => ctx.inputs[0] ?? []

/** Runs fn for item i; a NodeError without an item index gets it. */
function at<T>(i: number, fn: () => T): T {
  try {
    return fn()
  } catch (e) {
    if (e instanceof NodeError && e.itemIndex === undefined) e.itemIndex = i
    throw e
  }
}

const passed = (item: Item, i: number): Item => derive(item, i, item.json)

const UNIT_MS: Record<string, number> = { seconds: 1000, minutes: 60_000, hours: 3_600_000, days: 86_400_000 }
const toMs = (amount: unknown, unit: unknown): number => Math.max(0, Number(amount) || 0) * (UNIT_MS[String(unit)] ?? UNIT_MS.hours)

function parseDate(ctx: ItemsContext, v: unknown, label: string): DateTime {
  const dt = DateTime.isDateTime(v) ? v : v instanceof Date ? DateTime.fromJSDate(v) : typeof v === 'number' ? DateTime.fromMillis(v) : DateTime.fromISO(String(v ?? ''), { zone: ctx.workflow.timezone })
  if (!dt.isValid) throw new NodeError(`"${label}" is not a valid date`, { description: 'Use an ISO date like 2026-12-31T10:00:00.' })
  return dt
}

function filterItems(ctx: ItemsContext): { yes: Item[]; no: Item[] } {
  const yes: Item[] = []
  const no: Item[] = []
  input0(ctx).forEach((item, i) => {
    const ok = at(i, () => evaluateFilter(ctx.param<FilterValue>('conditions', i), { ignoreCase: ctx.param<boolean>('options.ignoreCase', i, false) === true, looseTypeValidation: ctx.param<boolean>('looseTypeValidation', i, false) === true }))
    ;(ok ? yes : no).push(passed(item, i))
  })
  return { yes, no }
}

const ifNode: ItemsNodeExecutor = {
  async run(ctx) {
    const { yes, no } = filterItems(ctx)
    return none([yes, no])
  },
}

const filterNode: ItemsNodeExecutor = {
  async run(ctx) {
    return none([filterItems(ctx).yes])
  },
}

const switchNode: ItemsNodeExecutor = {
  async run(ctx) {
    const mode = ctx.param<string>('mode', 0, 'rules')
    const items = input0(ctx)
    if (mode === 'expression') {
      const n = Math.max(1, Number(ctx.param('numberOutputs', 0, 4)) || 4)
      const outputs: Item[][] = Array.from({ length: n }, () => [])
      items.forEach((item, i) =>
        at(i, () => {
          const idx = Number(ctx.param('output', i, 0))
          if (!Number.isInteger(idx) || idx < 0 || idx >= n) throw new NodeError(`The output index ${String(ctx.param('output', i, 0))} is not allowed`, { description: `It has to be a whole number between 0 and ${n - 1}.` })
          outputs[idx].push(passed(item, i))
        }),
      )
      return none(outputs)
    }
    const ruleCount = (((ctx.rawParam('rules', { values: [] }) as { values?: unknown[] } | undefined)?.values ?? []) as unknown[]).length
    const fallback = String(ctx.param('options.fallbackOutput', 0, 'none'))
    const extra = fallback === 'extra'
    const outputs: Item[][] = Array.from({ length: Math.max(1, ruleCount + (extra ? 1 : 0)) }, () => [])
    const all = ctx.param<boolean>('options.allMatchingOutputs', 0, false) === true
    items.forEach((item, i) =>
      at(i, () => {
        const rules = ctx.param<{ conditions?: FilterValue }[]>('rules.values', i, []) ?? []
        const opts = { ignoreCase: ctx.param<boolean>('options.ignoreCase', i, false) === true, looseTypeValidation: ctx.param<boolean>('options.looseTypeValidation', i, false) === true }
        let hit = false
        for (let r = 0; r < rules.length; r++) {
          if (!evaluateFilter(rules[r]?.conditions, opts)) continue
          hit = true
          outputs[r].push(passed(item, i))
          if (!all) break
        }
        if (hit) return
        if (extra) outputs[ruleCount].push(passed(item, i))
        else if (/^\d+$/.test(fallback) && Number(fallback) < ruleCount) outputs[Number(fallback)].push(passed(item, i))
      }),
    )
    return none(outputs)
  },
}

interface Clash {
  resolveClash?: string
  mergeMode?: string
  overrideEmpty?: boolean
}

const isEmptyValue = (v: unknown) => v === null || v === undefined || v === ''

/** a is input 1's json, b input 2's. */
function mergeJson(a: Record<string, unknown>, b: Record<string, unknown>, clash: Clash): Record<string, unknown> {
  if (clash.resolveClash === 'addSuffix') {
    const out: Record<string, unknown> = {}
    for (const k of Object.keys(a)) out[k in b ? `${k}_1` : k] = a[k]
    for (const k of Object.keys(b)) out[k in a ? `${k}_2` : k] = b[k]
    return out
  }
  const [base, top] = clash.resolveClash === 'preferInput1' ? [b, a] : [a, b]
  const out = clash.mergeMode === 'shallowMerge' ? { ...base, ...top } : deepMerge(base, top)
  if (clash.overrideEmpty) for (const k of Object.keys(top)) if (isEmptyValue(top[k]) && k in base && !isEmptyValue(base[k])) out[k] = base[k]
  return out
}

function mergePair(x: Item, i: number, y: Item, j: number, clash: Clash): Item {
  const out: Item = { json: mergeJson(x.json, y.json, clash), pairedItem: [{ item: i, input: 0 }, { item: j, input: 1 }] }
  if (x.binary || y.binary) out.binary = { ...x.binary, ...y.binary }
  return out
}

const single = (item: Item, i: number, input: number): Item => ({ ...item, pairedItem: { item: i, input } })

const mergeNode: ItemsNodeExecutor = {
  async run(ctx) {
    const mode = ctx.param<string>('mode', 0, 'append')
    const slot = (n: number): Item[] => ctx.inputs[n] ?? []
    if (mode === 'combineBySql') throw new NodeError('Merge by SQL query is not supported', { description: 'Use "Combine" with matching fields, or a Code node.' })
    if (mode === 'append') {
      const n = Math.max(2, Number(ctx.param('numberInputs', 0, 2)) || 2)
      const out: Item[] = []
      for (let s = 0; s < n; s++) slot(s).forEach((it, i) => out.push(single(it, i, s)))
      return none([out])
    }
    if (mode === 'chooseBranch') {
      if (ctx.param('output', 0, 'specifiedInput') === 'empty') return none([[{ json: {} }]])
      const n = Math.max(1, Number(ctx.param('useDataOfInput', 0, 1)) || 1)
      return none([slot(n - 1).map((it, i) => single(it, i, n - 1))])
    }
    if (mode !== 'combine') throw new NodeError(`Unknown merge mode "${mode}"`)

    const a = slot(0)
    const b = slot(1)
    const clash = (ctx.param<Clash | undefined>('options.clashHandling.values', 0, undefined) ?? {}) as Clash
    const by = ctx.param<string>('combineBy', 0, 'combineByFields')

    if (by === 'combineByPosition') {
      const out: Item[] = []
      const n = Math.min(a.length, b.length)
      for (let k = 0; k < n; k++) out.push(mergePair(a[k], k, b[k], k, clash))
      if (ctx.param<boolean>('options.includeUnpaired', 0, false) === true) {
        for (let k = n; k < a.length; k++) out.push(single(a[k], k, 0))
        for (let k = n; k < b.length; k++) out.push(single(b[k], k, 1))
      }
      return none([out])
    }
    if (by === 'combineAll') {
      const out: Item[] = []
      a.forEach((x, i) => b.forEach((y, j) => out.push(mergePair(x, i, y, j, clash))))
      return none([out])
    }

    // matching fields
    const dot = ctx.param<boolean>('options.disableDotNotation', 0, false) !== true
    const fuzzy = ctx.param<boolean>('options.fuzzyCompare', 0, false) === true
    const advanced = ctx.param<boolean>('advanced', 0, false) === true
    const pairs: { f1: string; f2: string }[] = advanced
      ? (ctx.param<{ field1?: string; field2?: string }[]>('mergeByFields.values', 0, []) ?? []).filter(p => p.field1 || p.field2).map(p => ({ f1: String(p.field1 || p.field2), f2: String(p.field2 || p.field1) }))
      : String(ctx.param('fieldsToMatchString', 0, ''))
          .split(',')
          .map(s => s.trim())
          .filter(Boolean)
          .map(f => ({ f1: f, f2: f }))
    if (!pairs.length) throw new NodeError('You need to define at least one pair of fields in "Fields to match" to match on')
    const kk = (v: unknown) => (fuzzy && (typeof v !== 'object' || v === null) ? `p:${String(v ?? '')}` : keyOf(v))
    const rowKey = (item: Item, side: 1 | 2): string | null => {
      const parts: string[] = []
      for (const p of pairs) {
        const v = getPath(item.json, side === 1 ? p.f1 : p.f2, dot)
        if (v === undefined) return null
        parts.push(kk(v))
      }
      return parts.join('\u0000')
    }
    const index = new Map<string, number[]>()
    b.forEach((y, j) => {
      const k = rowKey(y, 2)
      if (k !== null) (index.get(k) ?? index.set(k, []).get(k)!).push(j)
    })
    const first = ctx.param('options.multipleMatches', 0, 'all') === 'first'
    const matches1: number[][] = a.map(x => {
      const k = rowKey(x, 1)
      const m = k === null ? [] : (index.get(k) ?? [])
      return first ? m.slice(0, 1) : m
    })
    const matched2 = new Set<number>()
    matches1.forEach(m => m.forEach(j => matched2.add(j)))
    const joinMode = ctx.param<string>('joinMode', 0, 'keepMatches')
    const from = ctx.param<string>('outputDataFrom', 0, 'both')
    const out: Item[] = []
    const merged = () => a.forEach((x, i) => matches1[i].forEach(j => out.push(mergePair(x, i, b[j], j, clash))))
    const un1 = () => a.forEach((x, i) => !matches1[i].length && out.push(single(x, i, 0)))
    const un2 = () => b.forEach((y, j) => !matched2.has(j) && out.push(single(y, j, 1)))

    switch (joinMode) {
      case 'keepMatches':
        if (from === 'input1') a.forEach((x, i) => matches1[i].length && out.push(single(x, i, 0)))
        else if (from === 'input2') b.forEach((y, j) => matched2.has(j) && out.push(single(y, j, 1)))
        else merged()
        break
      case 'keepNonMatches':
        if (from !== 'input2') un1()
        if (from !== 'input1') un2()
        break
      case 'keepEverything':
        merged()
        un1()
        un2()
        break
      case 'enrichInput1':
        a.forEach((x, i) => (matches1[i].length ? matches1[i].forEach(j => out.push(mergePair(x, i, b[j], j, clash))) : out.push(single(x, i, 0))))
        break
      case 'enrichInput2': {
        const by2 = b.map(() => [] as number[])
        matches1.forEach((m, i) => m.forEach(j => by2[j].push(i)))
        b.forEach((y, j) => (by2[j].length ? by2[j].forEach(i => out.push(mergePair(a[i], i, y, j, clash))) : out.push(single(y, j, 1))))
        break
      }
      default:
        throw new NodeError(`Unknown output type "${joinMode}"`)
    }
    return none([out])
  },
}

interface LoopState {
  queue: Item[]
  processed: Item[]
  noItemsLeft: boolean
  currentRunIndex: number
}

const splitInBatchesNode: ItemsNodeExecutor = {
  async run(ctx) {
    const size = Math.max(1, Math.floor(Number(ctx.param('batchSize', 0, 1)) || 1))
    const reset = ctx.param<boolean>('options.reset', 0, false) === true
    let st = ctx.nodeState.get<LoopState>()
    if (!st || reset) {
      const queue = input0(ctx).map((it, i) => ({ ...it, pairedItem: { item: i } }))
      const batch = queue.splice(0, size)
      if (!batch.length) {
        ctx.nodeState.set(undefined)
        return none([[], []])
      }
      st = { queue, processed: [], noItemsLeft: queue.length === 0, currentRunIndex: 0 }
      ctx.nodeState.set(st)
      return none([[], batch])
    }
    st.processed.push(...input0(ctx))
    if (!st.queue.length) {
      // Like n8n, the state stays after "done": items that come back later join the processed list
      // and "done" fires again with all of them. Turn on Reset to start over with new input.
      st.noItemsLeft = true
      ctx.nodeState.set(st)
      return none([[...st.processed], []])
    }
    const batch = st.queue.splice(0, size)
    st.noItemsLeft = st.queue.length === 0
    st.currentRunIndex += 1
    ctx.nodeState.set(st)
    return none([[], batch])
  },
}

const waitNode: ItemsNodeExecutor = {
  async run(ctx) {
    const resume = ctx.param<string>('resume', 0, 'timeInterval')
    const items = input0(ctx).map(passed)
    if (resume === 'timeInterval') {
      const ms = toMs(ctx.param('amount', 0, 1), ctx.param('unit', 0, 'hours'))
      if (ms <= 0) return none([items])
      return { kind: 'delay', until: new Date(ctx.now.getTime() + ms).toISOString(), state: { resume } }
    }
    if (resume === 'specificTime') {
      const when = parseDate(ctx, ctx.param('dateTime', 0), 'Date and time')
      if (when.toMillis() <= ctx.now.getTime()) return none([items])
      return { kind: 'delay', until: when.toUTC().toISO()!, state: { resume } }
    }
    if (resume !== 'webhook' && resume !== 'form') throw new NodeError(`Unknown resume option "${resume}"`)
    let timeoutAt: string | null = null
    if (ctx.param<boolean>('limitWaitTime', 0, false) === true) {
      timeoutAt =
        ctx.param('limitType', 0, 'afterTimeInterval') === 'atSpecifiedTime'
          ? parseDate(ctx, ctx.param('maxDateAndTime', 0), 'Max date and time').toUTC().toISO()
          : new Date(ctx.now.getTime() + toMs(ctx.param('resumeAmount', 0, 1), ctx.param('resumeUnit', 0, 'hours'))).toISOString()
    }
    const options = (ctx.rawParam('options', {}) as Record<string, unknown>) ?? {}
    // A form wait parks the same way: the form page at $execution.resumeFormUrl posts to the same token.
    return { kind: 'wait', wait: { event: 'webhook', match: { resumeRun: ctx.run.id, node: ctx.node.id }, timeoutAt }, state: { resume, httpMethod: resume === 'form' ? 'POST' : ctx.param('httpMethod', 0, 'GET'), options } }
  },
  async resume(ctx, event) {
    if (event === 'timeout') return none([input0(ctx).map(passed)])
    const d = (event.data ?? {}) as Record<string, unknown>
    if (ctx.param('resume', 0, 'timeInterval') === 'form') {
      // Like n8n: the submitted fields are the item; uploaded files its binary.
      const body = isPlainObject(d.body) ? { ...d.body } : {}
      const binary = isPlainObject(body.__binary) ? (body.__binary as Item['binary']) : undefined
      delete body.__binary
      return none([[{ json: body, ...(binary ? { binary } : {}), pairedItem: { item: 0 } }]])
    }
    return none([[{ json: { headers: d.headers ?? {}, params: d.params ?? {}, query: d.query ?? {}, body: d.body ?? {} }, pairedItem: { item: 0 } }]])
  },
}

// A Form page parks like a Wait on form submitted (the browser is sent to $execution.resumeFormUrl); the ending keeps
// what the last screen shows in the node's state, read by items/form-wait.ts, and passes the items on as n8n does.
const formNode: ItemsNodeExecutor = {
  async run(ctx) {
    const items = input0(ctx).map(passed)
    if (ctx.param('operation', 0, 'page') === 'completion') {
      const respondWith = String(ctx.param('respondWith', 0, 'text'))
      ctx.nodeState.set({
        respondWith,
        title: String(ctx.param('completionTitle', 0, '') ?? ''),
        message: String(ctx.param('completionMessage', 0, '') ?? ''),
        redirectUrl: String(ctx.param('redirectUrl', 0, '') ?? ''),
        text: String(ctx.param('responseText', 0, '') ?? ''),
        pageTitle: String(ctx.param('options.formTitle', 0, '') ?? ''),
      })
      return none([items])
    }
    return { kind: 'wait', wait: { event: 'webhook', match: { resumeRun: ctx.run.id, node: ctx.node.id }, timeoutAt: null }, state: { resume: 'form', httpMethod: 'POST' } }
  },
  async resume(ctx, event) {
    if (event === 'timeout') return none([input0(ctx).map(passed)])
    const d = (event.data ?? {}) as Record<string, unknown>
    const body = isPlainObject(d.body) ? { ...d.body } : {}
    const binary = isPlainObject(body.__binary) ? (body.__binary as Item['binary']) : undefined
    delete body.__binary
    return none([[{ json: body, ...(binary ? { binary } : {}), pairedItem: { item: 0 } }]])
  },
}

const stopAndErrorNode: ItemsNodeExecutor = {
  async run(ctx) {
    if (ctx.param('errorType', 0, 'errorMessage') === 'errorObject') {
      let obj = ctx.param<unknown>('errorObject', 0, {})
      if (typeof obj === 'string') {
        try {
          obj = JSON.parse(obj)
        } catch {
          throw new NodeError('"Error object" is not valid JSON', { fatal: true })
        }
      }
      const message = isPlainObject(obj) && typeof obj.message === 'string' ? obj.message : JSON.stringify(obj)
      throw new NodeError(message, { fatal: true, description: JSON.stringify(obj) })
    }
    throw new NodeError(String(ctx.param('errorMessage', 0, '') || 'Workflow stopped'), { fatal: true })
  },
}

const noOpNode: ItemsNodeExecutor = {
  async run(ctx) {
    return none([input0(ctx).map(passed)])
  },
}

const executeWorkflowNode: ItemsNodeExecutor = {
  async run(ctx) {
    if (ctx.param('source', 0, 'database') === 'parameter') throw new NodeError('Running a workflow defined in the node is not supported', { description: 'Save it as a workflow and choose it from the list.' })
    const id = String(ctx.param('workflowId', 0, '') ?? '')
    if (!id) throw new NodeError('Choose the workflow to run')
    const wait = ctx.param<boolean>('options.waitForSubWorkflow', 0, true) !== false
    const items = input0(ctx)
    const mapped = (i: number): Item => {
      const inputs = ctx.param<Record<string, unknown> | undefined>('workflowInputs', i)
      return isPlainObject(inputs) && Object.keys(inputs).length ? { json: inputs } : items[i]
    }
    if (ctx.param('mode', 0, 'once') === 'each') {
      const out: Item[] = []
      for (let i = 0; i < items.length; i++) {
        const res = await ctx.helpers.executeWorkflow(id, [mapped(i)], { wait })
        if (res === null) out.push(passed(items[i], i))
        else res.forEach(r => out.push({ ...r, pairedItem: { item: i } }))
      }
      return none([out])
    }
    const res = await ctx.helpers.executeWorkflow(id, items.map((_, i) => mapped(i)), { wait })
    if (res === null) return none([items.map(passed)])
    return none([res.map(r => ({ ...r, pairedItem: { item: 0 } }))])
  },
}

const b64url = (v: Buffer | string) => Buffer.from(v).toString('base64url')

const respondToWebhookNode: ItemsNodeExecutor = {
  async run(ctx) {
    const items = input0(ctx)
    const first = items[0]
    const options = (ctx.rawParam('options', {}) as Record<string, unknown>) ?? {}
    const with_ = ctx.param<string>('respondWith', 0, 'firstIncomingItem')
    const headers: Record<string, string> = {}
    for (const h of ctx.param<{ name?: string; value?: unknown }[]>('options.responseHeaders.entries', 0, []) ?? []) if (h?.name) headers[String(h.name)] = String(h.value ?? '')
    const code = Number(ctx.param('options.responseCode', 0, 200)) || 200
    const key = String(ctx.param('options.responseKey', 0, '') ?? '')
    const wrap = (v: unknown) => (key ? { [key]: v } : v)
    const res: Parameters<ItemsContext['helpers']['respond']>[0] = { status: code, headers }
    switch (with_) {
      case 'allIncomingItems':
        res.body = wrap(items.map(it => it.json))
        break
      case 'firstIncomingItem':
        res.body = wrap(first?.json ?? {})
        break
      case 'json': {
        const raw = ctx.param<unknown>('responseBody', 0, '')
        if (typeof raw === 'string') {
          try {
            res.body = raw.trim() === '' ? {} : JSON.parse(raw)
          } catch {
            throw new NodeError('"Response body" is not valid JSON')
          }
        } else res.body = raw
        break
      }
      case 'text':
        res.body = String(ctx.param('responseBody', 0, '') ?? '')
        headers['content-type'] ??= 'text/plain; charset=utf-8'
        break
      case 'noData':
        break
      case 'redirect': {
        const url = String(ctx.param('redirectURL', 0, '') ?? '')
        if (!url) throw new NodeError('Enter the redirect URL')
        res.status = options.responseCode !== undefined ? code : 307
        headers.Location = url
        break
      }
      case 'binary': {
        const name = String(ctx.param('inputDataFieldName', 0, 'data') ?? 'data')
        const bin = first?.binary?.[name]
        if (!bin) throw new NodeError(`No binary data in field "${name}"`, { description: 'Check the field name on the incoming item.' })
        res.binary = bin
        break
      }
      case 'jwt': {
        const name = String(ctx.param('secret', 0, '') ?? '')
        const secret = name ? ctx.helpers.secret(name) : undefined
        if (!secret) throw new NodeError('The JWT secret is not set', { description: 'Enter the name of a platform secret.' })
        const head = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
        const payload = b64url(JSON.stringify(first?.json ?? {}))
        const sig = createHmac('sha256', secret).update(`${head}.${payload}`).digest('base64url')
        res.body = { token: `${head}.${payload}.${sig}` }
        break
      }
      default:
        throw new NodeError(`Unknown response type "${with_}"`)
    }
    await ctx.helpers.respond(res)
    return none([items.map(passed)])
  },
}

const executionDataNode: ItemsNodeExecutor = {
  async run(ctx) {
    const items = input0(ctx)
    const values: Record<string, string> = {}
    for (let i = 0; i < Math.max(1, items.length); i++) {
      for (const row of ctx.param<{ key?: unknown; value?: unknown }[]>('dataToSave.values', i, []) ?? []) {
        const k = String(row?.key ?? '').trim()
        if (!k) continue
        values[k.slice(0, 50)] = (typeof row.value === 'object' && row.value !== null ? JSON.stringify(row.value) : String(row.value ?? '')).slice(0, 1000)
      }
    }
    if (Object.keys(values).length) await ctx.helpers.setRunMeta(values)
    return none([items.map(passed)])
  },
}

export const FLOW_EXECUTORS: Record<string, ItemsNodeExecutor> = {
  'core.if': ifNode,
  'core.filter': filterNode,
  'core.switch': switchNode,
  'core.merge': mergeNode,
  'core.splitInBatches': splitInBatchesNode,
  'core.wait': waitNode,
  'core.stopAndError': stopAndErrorNode,
  'core.noOp': noOpNode,
  'core.executeWorkflow': executeWorkflowNode,
  'core.respondToWebhook': respondToWebhookNode,
  'core.executionData': executionDataNode,
  'core.form': formNode,
}
