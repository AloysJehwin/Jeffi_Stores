// Executors for the n8n core nodes (node-manifest/core-core.ts): Code, HTTP Request, GraphQL, RSS Read, Send Email, Debug Helper.

import { randomBytes } from 'node:crypto'
import { XMLParser } from 'fast-xml-parser'
import { NodeError } from '../errors'
import type { BinaryRef, HttpRequestOptions, HttpResponse, Item, ItemsContext, ItemsNodeExecutor, ItemsResult } from '../types'
import { asJson, derive, isPlainObject } from '../util'

const out = (outputs: Item[][]): ItemsResult => ({ kind: 'output', outputs })
const input0 = (ctx: ItemsContext): Item[] => ctx.inputs[0] ?? []

/** Runs fn for item i; any error comes back as a NodeError with the item index. */
async function atItem<T>(i: number, fn: () => Promise<T> | T): Promise<T> {
  try {
    return await fn()
  } catch (e) {
    if (e instanceof NodeError) {
      if (e.itemIndex === undefined) e.itemIndex = i
      throw e
    }
    throw new NodeError(e instanceof Error ? e.message : String(e), { itemIndex: i })
  }
}

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>(resolve => {
    if (ms <= 0 || signal.aborted) return resolve()
    const t = setTimeout(resolve, ms)
    signal.addEventListener('abort', () => (clearTimeout(t), resolve()), { once: true })
  })

function asObject(v: unknown, label: string): Record<string, unknown> {
  if (typeof v === 'string') {
    if (v.trim() === '') return {}
    try {
      const p = JSON.parse(v)
      if (isPlainObject(p)) return p
    } catch {
      /* reported below */
    }
    throw new NodeError(`${label} is not valid JSON`, { description: 'It must be a JSON object, like {"name": "value"}.' })
  }
  if (isPlainObject(v)) return v
  if (v === undefined || v === null) return {}
  throw new NodeError(`${label} must be a JSON object`)
}

const scalar = (v: unknown): string | number | boolean => (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' ? v : v === null || v === undefined ? '' : JSON.stringify(v))

type Row = { name?: unknown; value?: unknown }
function rowsToRecord(rows: Row[] | undefined): Record<string, unknown> {
  const r: Record<string, unknown> = {}
  for (const row of rows ?? []) if (row && row.name !== undefined && String(row.name) !== '') r[String(row.name)] = row.value
  return r
}

function flattenQuery(q: Record<string, unknown>, format: string): NonNullable<HttpRequestOptions['query']> {
  const o: NonNullable<HttpRequestOptions['query']> = {}
  for (const [k, v] of Object.entries(q)) {
    if (!Array.isArray(v)) o[k] = scalar(v)
    else if (format === 'indices') v.forEach((x, n) => (o[`${k}[${n}]`] = scalar(x)))
    else if (format === 'repeat') o[k] = v.map(scalar)
    else o[`${k}[]`] = v.map(scalar)
  }
  return o
}

const codeNode: ItemsNodeExecutor = {
  async run(ctx) {
    if (ctx.param('language', 0, 'javaScript') === 'pythonNative') throw new NodeError('Python is not available', { description: 'Use JavaScript.' })
    const mode = ctx.param<string>('mode', 0, 'runOnceForAllItems')
    const code = String(ctx.rawParam('jsCode', '') ?? '')
    const r = await ctx.helpers.runCode(code, mode === 'runOnceForEachItem' ? 'each' : 'all', input0(ctx))
    for (const line of r.logs) ctx.log('info', line)
    return out([r.items])
  },
}

// ---- HTTP Request ----

const isEmptyBody = (b: unknown): boolean => b === undefined || b === null || b === '' || (Array.isArray(b) && b.length === 0) || (isPlainObject(b) && Object.keys(b).length === 0)

function buildHttp(ctx: ItemsContext, i: number, item: Item): HttpRequestOptions {
  const url = String(ctx.param('url', i, '') ?? '').trim()
  if (!url) throw new NodeError('Enter the URL to call')
  if (!/^https?:\/\//i.test(url)) throw new NodeError('Invalid URL', { description: `"${url}" must start with http:// or https://` })
  const o: HttpRequestOptions = { method: String(ctx.param('method', i, 'GET')).toUpperCase(), url, ignoreHttpStatusErrors: true }
  if (ctx.param('authentication', i, 'none') === 'connection') {
    const id = ctx.param<string | undefined>('connectionId', i)
    if (!id) throw new NodeError('Choose the connection to use')
    o.connectionId = id
  }
  if (ctx.param<boolean>('sendQuery', i, false) === true) {
    const q = ctx.param('specifyQuery', i, 'keypair') === 'json' ? asObject(ctx.param('jsonQuery', i), 'The query JSON') : rowsToRecord(ctx.param<Row[]>('queryParameters.parameters', i, []))
    o.query = flattenQuery(q, String(ctx.param('options.queryParameterArrays', i, 'brackets')))
  }
  if (ctx.param<boolean>('sendHeaders', i, false) === true) {
    const h = ctx.param('specifyHeaders', i, 'keypair') === 'json' ? asObject(ctx.param('jsonHeaders', i), 'The headers JSON') : rowsToRecord(ctx.param<Row[]>('headerParameters.parameters', i, []))
    o.headers = Object.fromEntries(Object.entries(h).map(([k, v]) => [k, String(scalar(v))]))
  }
  if (ctx.param<boolean>('sendBody', i, false) === true) {
    const ct = ctx.param<string>('contentType', i, 'json')
    if (ct === 'raw') {
      o.body = String(ctx.param('body', i, '') ?? '')
      o.bodyType = 'raw'
      const rct = String(ctx.param('rawContentType', i, '') ?? '')
      if (rct) o.contentType = rct
    } else if (ct === 'binaryData') {
      const name = String(ctx.param('inputDataFieldName', i, '') ?? '')
      const ref = item.binary?.[name]
      if (!ref) throw new NodeError(`No binary data in field "${name}"`, { description: 'Check the field name on the incoming item.' })
      o.body = ref
      o.bodyType = 'binary'
      o.contentType = ref.mimeType
    } else if (ct === 'multipart-form-data') {
      const body: Record<string, unknown> = {}
      for (const row of ctx.param<(Row & { parameterType?: string; inputDataFieldName?: string })[]>('bodyParameters.parameters', i, []) ?? []) {
        if (!row?.name) continue
        if (row.parameterType === 'formBinaryData') {
          const field = String(row.inputDataFieldName ?? '')
          const ref = item.binary?.[field]
          if (!ref) throw new NodeError(`No binary data in field "${field}"`, { description: 'Check the field name on the incoming item.' })
          body[String(row.name)] = ref
        } else body[String(row.name)] = row.value
      }
      o.body = body
      o.bodyType = 'multipart'
    } else {
      o.body = ctx.param('specifyBody', i, 'keypair') === 'json' ? asObject(ctx.param('jsonBody', i), 'The body JSON') : rowsToRecord(ctx.param<Row[]>('bodyParameters.parameters', i, []))
      o.bodyType = ct === 'form-urlencoded' ? 'form' : 'json'
    }
  }
  const fmt = String(ctx.param('options.response.response.responseFormat', i, 'autodetect'))
  o.responseFormat = fmt === 'autodetect' ? 'auto' : (fmt as 'json' | 'text' | 'file')
  if (ctx.param<boolean>('options.response.response.fullResponse', i, false) === true) o.fullResponse = true
  const follow = ctx.param<boolean | undefined>('options.redirect.redirect.followRedirects', i)
  if (follow !== undefined) o.followRedirects = follow !== false
  const max = ctx.param<number | undefined>('options.redirect.redirect.maxRedirects', i)
  if (max !== undefined) o.maxRedirects = Number(max)
  const timeout = Number(ctx.param('options.timeout', i, 0))
  if (timeout > 0) o.timeoutMs = timeout
  return o
}

function httpOutput(ctx: ItemsContext, i: number, res: HttpResponse): Item[] {
  const prop = String(ctx.param('options.response.response.outputPropertyName', i, 'data') || 'data')
  const full = ctx.param<boolean>('options.response.response.fullResponse', i, false) === true
  const pair = { item: i }
  if (full) {
    const it: Item = { json: { headers: res.headers, statusCode: res.status, body: res.binary ? undefined : res.body }, pairedItem: pair }
    if (res.binary) it.binary = { [prop]: res.binary }
    return [it]
  }
  if (res.binary) return [{ json: {}, binary: { [prop]: res.binary as BinaryRef }, pairedItem: pair }]
  if (Array.isArray(res.body)) return res.body.map(el => ({ json: asJson(el), pairedItem: pair }))
  if (isPlainObject(res.body)) return [{ json: res.body, pairedItem: pair }]
  return [{ json: { [prop]: res.body ?? '' }, pairedItem: pair }]
}

function excerpt(body: unknown): string {
  const s = typeof body === 'string' ? body : JSON.stringify(body) ?? ''
  return s.length > 500 ? `${s.slice(0, 500)}...` : s
}

async function httpItem(ctx: ItemsContext, i: number, item: Item): Promise<Item[]> {
  const base = buildHttp(ctx, i, item)
  const neverError = ctx.param<boolean>('options.response.response.neverError', i, false) === true
  const mode = String(ctx.param('options.pagination.pagination.paginationMode', i, 'off'))
  const paginate = mode === 'updateAParameterInEachRequest' || mode === 'responseContainsNextURL'
  const fail = (res: HttpResponse) => new NodeError(`Request failed with status code ${res.status}`, { description: excerpt(res.body) })

  if (!paginate) {
    const res = await ctx.helpers.httpRequest(base)
    if (res.status >= 400 && !neverError) throw fail(res)
    return httpOutput(ctx, i, res)
  }

  const completeWhen = String(ctx.param('options.pagination.pagination.paginationCompleteWhen', i, 'responseIsEmpty'))
  const codes = String(ctx.param('options.pagination.pagination.statusCodesWhenComplete', i, ''))
    .split(',')
    .map(s => Number(s.trim()))
    .filter(n => Number.isFinite(n) && n > 0)
  const limitPages = ctx.param<boolean>('options.pagination.pagination.limitPagesFetched', i, false) === true
  const maxPages = Math.min(1000, limitPages ? Math.max(1, Number(ctx.param('options.pagination.pagination.maxRequests', i, 100)) || 100) : 1000)
  const interval = Number(ctx.param('options.pagination.pagination.requestInterval', i, 0)) || 0
  const rows = (ctx.rawParam('options.pagination.pagination.parameters.parameters', []) as { type?: string; name?: string; value?: unknown }[]) ?? []
  const nextExpr = ctx.rawParam('options.pagination.pagination.nextURL', '')
  const doneExpr = ctx.rawParam('options.pagination.pagination.completeExpression', '')

  // The first request already carries page 0 values; one that needs a response is left out.
  const withParams = (o: HttpRequestOptions, response: unknown, pageCount: number): HttpRequestOptions => {
    const n: HttpRequestOptions = { ...o, query: { ...o.query }, headers: { ...o.headers } }
    for (const row of rows) {
      if (!row?.name) continue
      let v: unknown
      try {
        v = ctx.evaluate(String(row.value ?? ''), i, { $response: response, $pageCount: pageCount, $request: o })
      } catch {
        continue
      }
      if (v === undefined) continue
      if (row.type === 'headers') n.headers![String(row.name)] = String(scalar(v))
      else if (row.type === 'body') n.body = { ...(isPlainObject(n.body) ? n.body : {}), [String(row.name)]: v }
      else n.query![String(row.name)] = scalar(v)
    }
    return n
  }

  const all: Item[] = []
  let current = mode === 'updateAParameterInEachRequest' ? withParams(base, undefined, 0) : base
  for (let pageCount = 1; ; pageCount++) {
    const res = await ctx.helpers.httpRequest(current)
    const response = { body: res.body, headers: res.headers, statusCode: res.status }
    const statusStop = completeWhen === 'receiveSpecificStatusCodes' && codes.includes(res.status)
    const isErr = res.status >= 400 && !neverError
    if (isErr && !statusStop) throw fail(res)
    if (!isErr) all.push(...httpOutput(ctx, i, res))
    let stop = statusStop || isErr
    if (!stop && completeWhen === 'responseIsEmpty') stop = isEmptyBody(res.body) && !res.binary
    if (!stop && completeWhen === 'other' && doneExpr) stop = !!ctx.evaluate(String(doneExpr), i, { $response: response, $pageCount: pageCount, $request: current })
    let next: HttpRequestOptions | null = null
    if (!stop) {
      if (mode === 'responseContainsNextURL') {
        const u = ctx.evaluate(String(nextExpr ?? ''), i, { $response: response, $pageCount: pageCount, $request: current })
        if (typeof u === 'string' && u.trim() && u !== current.url) next = { ...current, url: u.trim(), query: undefined }
      } else next = withParams(current, response, pageCount)
    }
    if (!next || pageCount >= maxPages) break
    await sleep(interval, ctx.signal)
    current = next
  }
  return all
}

const httpRequestNode: ItemsNodeExecutor = {
  async run(ctx) {
    const items = input0(ctx)
    const size = Math.max(0, Math.floor(Number(ctx.param('options.batching.batch.batchSize', 0, 0)) || 0))
    const gap = Number(ctx.param('options.batching.batch.batchInterval', 0, 0)) || 0
    const results: Item[][] = []
    if (size > 0) {
      for (let s = 0; s < items.length; s += size) {
        const chunk = items.slice(s, s + size)
        results.push(...(await Promise.all(chunk.map((it, k) => atItem(s + k, () => httpItem(ctx, s + k, it))))))
        if (s + size < items.length) await sleep(gap, ctx.signal)
      }
    } else {
      for (let i = 0; i < items.length; i++) results.push(await atItem(i, () => httpItem(ctx, i, items[i])))
    }
    return out([results.flat()])
  },
}

// ---- GraphQL ----

const graphqlNode: ItemsNodeExecutor = {
  async run(ctx) {
    const items = input0(ctx)
    const result: Item[] = []
    for (let i = 0; i < items.length; i++) {
      await atItem(i, async () => {
        const url = String(ctx.param('endpoint', i, '') ?? '').trim()
        if (!/^https?:\/\//i.test(url)) throw new NodeError('Invalid endpoint', { description: 'It must start with http:// or https://' })
        const query = String(ctx.param('query', i, '') ?? '')
        if (!query.trim()) throw new NodeError('Enter the GraphQL query')
        const method = String(ctx.param('requestMethod', i, 'POST')).toUpperCase()
        const headers = Object.fromEntries(Object.entries(rowsToRecord(ctx.param<Row[]>('headerParametersUi.parameter', i, []))).map(([k, v]) => [k, String(scalar(v))]))
        const o: HttpRequestOptions = { method, url, headers, ignoreHttpStatusErrors: true, responseFormat: ctx.param('responseFormat', i, 'json') === 'string' ? 'text' : 'json' }
        if (ctx.param('authentication', i, 'none') === 'connection') {
          const id = ctx.param<string | undefined>('connectionId', i)
          if (!id) throw new NodeError('Choose the connection to use')
          o.connectionId = id
        }
        const variables = asObject(ctx.param('variables', i, ''), 'The variables')
        const operationName = String(ctx.param('operationName', i, '') ?? '')
        if (method === 'GET') {
          o.query = { query, ...(Object.keys(variables).length ? { variables: JSON.stringify(variables) } : {}), ...(operationName ? { operationName } : {}) }
        } else if (ctx.param('requestFormat', i, 'graphql') === 'json') {
          o.body = { query, ...(Object.keys(variables).length ? { variables } : {}), ...(operationName ? { operationName } : {}) }
          o.bodyType = 'json'
        } else {
          o.body = query
          o.bodyType = 'raw'
          o.contentType = 'application/graphql'
        }
        const res = await ctx.helpers.httpRequest(o)
        if (res.status >= 400) throw new NodeError(`Request failed with status code ${res.status}`, { description: excerpt(res.body) })
        if (o.responseFormat === 'text') {
          result.push({ json: { [String(ctx.param('dataPropertyName', i, 'data') || 'data')]: typeof res.body === 'string' ? res.body : JSON.stringify(res.body) }, pairedItem: { item: i } })
          return
        }
        const body = res.body
        if (isPlainObject(body) && Array.isArray(body.errors) && body.errors.length) throw new NodeError('GraphQL Error', { description: JSON.stringify(body.errors) })
        result.push({ json: asJson(body), pairedItem: { item: i } })
      })
    }
    return out([result])
  },
}

// ---- RSS Read ----

const text = (v: unknown): string => {
  if (typeof v === 'string') return v
  if (typeof v === 'number') return String(v)
  if (isPlainObject(v) && '#text' in v) return String(v['#text'])
  return ''
}
const list = (v: unknown): unknown[] => (v === undefined || v === null ? [] : Array.isArray(v) ? v : [v])
const snippet = (html: string): string => html.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim()
const isoOf = (v: string): string | undefined => {
  const t = Date.parse(v)
  return Number.isNaN(t) ? undefined : new Date(t).toISOString()
}

function parseFeed(xml: string): Record<string, unknown>[] {
  const doc = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_', textNodeName: '#text', trimValues: true }).parse(xml) as Record<string, unknown>
  const entries: Record<string, unknown>[] = []
  const set = (o: Record<string, unknown>, k: string, v: unknown) => {
    if (v !== undefined && v !== '' && !(Array.isArray(v) && !v.length)) o[k] = v
  }
  const rss = (doc.rss as Record<string, unknown> | undefined)?.channel ?? (doc['rdf:RDF'] as Record<string, unknown> | undefined)
  if (isPlainObject(rss) || Array.isArray(rss)) {
    const channel = (Array.isArray(rss) ? rss[0] : rss) as Record<string, unknown>
    for (const raw of list(channel.item ?? (doc['rdf:RDF'] as Record<string, unknown> | undefined)?.item)) {
      const it = raw as Record<string, unknown>
      const e: Record<string, unknown> = {}
      const content = text(it['content:encoded']) || text(it.description)
      const pub = text(it.pubDate) || text(it['dc:date'])
      set(e, 'title', text(it.title))
      set(e, 'link', text(it.link))
      set(e, 'pubDate', pub)
      set(e, 'isoDate', pub ? isoOf(pub) : undefined)
      set(e, 'content', content)
      set(e, 'contentSnippet', snippet(content))
      set(e, 'guid', text(it.guid))
      set(e, 'categories', list(it.category).map(text).filter(Boolean))
      set(e, 'creator', text(it['dc:creator']) || text(it.author))
      entries.push(e)
    }
    return entries
  }
  const feed = doc.feed as Record<string, unknown> | undefined
  if (feed) {
    for (const raw of list(feed.entry)) {
      const it = raw as Record<string, unknown>
      const e: Record<string, unknown> = {}
      const links = list(it.link).filter(isPlainObject) as Record<string, unknown>[]
      const link = links.find(l => !l['@_rel'] || l['@_rel'] === 'alternate') ?? links[0]
      const content = text(it.content) || text(it.summary)
      const pub = text(it.published) || text(it.updated)
      set(e, 'title', text(it.title))
      set(e, 'link', link ? String(link['@_href'] ?? '') : text(it.link))
      set(e, 'pubDate', pub)
      set(e, 'isoDate', pub ? isoOf(pub) : undefined)
      set(e, 'content', content)
      set(e, 'contentSnippet', snippet(content))
      set(e, 'guid', text(it.id))
      set(e, 'categories', list(it.category).map(c => (isPlainObject(c) ? String(c['@_term'] ?? '') : text(c))).filter(Boolean))
      set(e, 'creator', isPlainObject(it.author) ? text(it.author.name) : text(it.author))
      entries.push(e)
    }
    return entries
  }
  throw new NodeError('The address did not return an RSS or Atom feed')
}

/** GETs a feed and returns its entries (RSS Read, RSS Feed Trigger). */
export async function fetchFeed(httpRequest: (o: HttpRequestOptions) => Promise<HttpResponse>, url: string): Promise<Record<string, unknown>[]> {
  if (!/^https?:\/\//i.test(url)) throw new NodeError('Invalid URL', { description: 'It must start with http:// or https://' })
  const res = await httpRequest({ method: 'GET', url, responseFormat: 'text', ignoreHttpStatusErrors: true })
  if (res.status >= 400) throw new NodeError(`Request failed with status code ${res.status}`, { description: excerpt(res.body) })
  return parseFeed(typeof res.body === 'string' ? res.body : JSON.stringify(res.body))
}

const rssFeedReadNode: ItemsNodeExecutor = {
  async run(ctx) {
    const entries = await fetchFeed(o => ctx.helpers.httpRequest(o), String(ctx.param('url', 0, '') ?? '').trim())
    return out([entries.map(json => ({ json, pairedItem: { item: 0 } }))])
  },
}

// ---- Send Email ----

const ATTRIBUTION = 'This email was sent automatically with Jeffi Stores workflows'

const emailSendNode: ItemsNodeExecutor = {
  async run(ctx) {
    const items = input0(ctx)
    const result: Item[] = []
    for (let i = 0; i < items.length; i++) {
      await atItem(i, async () => {
        const to = String(ctx.param('toEmail', i, '') ?? '').trim()
        if (!to) throw new NodeError('Enter who to send the email to')
        const format = ctx.param<string>('emailFormat', i, 'html')
        const attribute = ctx.param<boolean>('options.appendAttribution', i, true) !== false
        const msg: Parameters<ItemsContext['helpers']['sendEmail']>[0] = { to, subject: String(ctx.param('subject', i, '') ?? '') }
        const from = String(ctx.param('fromEmail', i, '') ?? '').trim()
        if (from) msg.from = from
        if (format !== 'html') msg.text = String(ctx.param('text', i, '') ?? '') + (attribute ? `\n\n---\n${ATTRIBUTION}` : '')
        if (format !== 'text') msg.html = String(ctx.param('html', i, '') ?? '') + (attribute ? `<br><br><em>${ATTRIBUTION}</em>` : '')
        for (const [k, key] of [['cc', 'ccEmail'], ['bcc', 'bccEmail'], ['replyTo', 'replyTo']] as const) {
          const v = String(ctx.param(`options.${key}`, i, '') ?? '').trim()
          if (v) msg[k] = v
        }
        const names = String(ctx.param('options.attachments', i, '') ?? '')
          .split(',')
          .map(s => s.trim())
          .filter(Boolean)
        if (names.length) {
          msg.attachments = names.map(n => {
            const ref = items[i].binary?.[n]
            if (!ref) throw new NodeError(`No binary data in field "${n}"`, { description: 'Check the attachment field names.' })
            return ref
          })
        }
        const sent = await ctx.helpers.sendEmail(msg)
        result.push({ json: { success: true, messageId: sent.id }, pairedItem: { item: i } })
      })
    }
    return out([result])
  },
}

// ---- Debug Helper ----

const hashSeed = (s: string): number => {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}

/** mulberry32: a small seeded generator, so one seed always gives the same data. */
function prng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const FIRST = ['Asha', 'Ben', 'Chitra', 'Dev', 'Esha', 'Farid', 'Gita', 'Hari', 'Isha', 'Jon', 'Kavya', 'Liam', 'Mira', 'Nikhil', 'Omar', 'Priya']
const LAST = ['Rao', 'Khan', 'Shah', 'Nair', 'Das', 'Iyer', 'Gill', 'Bose', 'Menon', 'Patel', 'Reddy', 'Singh', 'Verma', 'Kapoor', 'Joshi', 'Mehta']
const CITIES = ['Chennai', 'Mumbai', 'Delhi', 'Pune', 'Kochi', 'Jaipur', 'Surat', 'Indore']
const STREETS = ['Park Road', 'Lake View', 'Temple Street', 'Station Road', 'Garden Lane', 'Market Cross']
const TLDS = ['com', 'in', 'org', 'net', 'io']

function generate(type: string, r: () => number, o: { alphabet: string; length: number }): Record<string, unknown> {
  const pick = <T,>(a: T[]): T => a[Math.floor(r() * a.length)]
  const int = (n: number) => Math.floor(r() * n)
  const hex = (n: number) => Array.from({ length: n }, () => int(16).toString(16)).join('')
  const word = () => Array.from({ length: 5 + int(5) }, () => String.fromCharCode(97 + int(26))).join('')
  const uuid = () => `${hex(8)}-${hex(4)}-4${hex(3)}-${(8 + int(4)).toString(16)}${hex(3)}-${hex(12)}`
  switch (type) {
    case 'address': return { street: `${1 + int(999)} ${pick(STREETS)}`, city: pick(CITIES), postalCode: String(100000 + int(899999)), country: 'India' }
    case 'coordinates': return { latitude: Number((r() * 180 - 90).toFixed(6)), longitude: Number((r() * 360 - 180).toFixed(6)) }
    case 'email': return { email: `${word()}@${word()}.${pick(TLDS)}` }
    case 'ipv4': return { ipv4: Array.from({ length: 4 }, () => int(256)).join('.') }
    case 'ipv6': return { ipv6: Array.from({ length: 8 }, () => hex(4)).join(':') }
    case 'macAddress': return { macAddress: Array.from({ length: 6 }, () => hex(2)).join(':') }
    case 'nanoids': return { nanoid: Array.from({ length: o.length }, () => o.alphabet[int(o.alphabet.length)]).join('') }
    case 'url': return { url: `https://${word()}.${pick(TLDS)}/${word()}` }
    case 'user': {
      const first = pick(FIRST)
      const last = pick(LAST)
      return { uuid: uuid(), firstName: first, lastName: last, email: `${first}.${last}@${word()}.${pick(TLDS)}`.toLowerCase() }
    }
    case 'uuid': return { uuid: uuid() }
    case 'semver': return { semver: `${int(10)}.${int(30)}.${int(100)}` }
    default: throw new NodeError(`Unknown data type "${type}"`)
  }
}

const debugHelperNode: ItemsNodeExecutor = {
  async run(ctx) {
    const category = ctx.param<string>('category', 0, 'doNothing')
    if (category === 'throwError') {
      const type = String(ctx.param('throwErrorType', 0, 'NodeApiError'))
      throw new NodeError(String(ctx.param('throwErrorMessage', 0, 'Error!') ?? 'Error!'), { description: type })
    }
    if (category === 'randomData') {
      const type = String(ctx.param('randomDataType', 0, 'user'))
      const count = Math.max(1, Math.min(10000, Math.floor(Number(ctx.param('randomDataCount', 0, 10)) || 10)))
      const seed = String(ctx.param('randomDataSeed', 0, '') ?? '')
      const r = prng(seed ? hashSeed(seed) : randomBytes(4).readUInt32LE(0))
      const alphabet = String(ctx.param('nanoidAlphabet', 0, 'abcdefghijklmnopqrstuvwxyz0123456789') || 'abcdefghijklmnopqrstuvwxyz0123456789')
      const length = Math.max(1, Math.floor(Number(ctx.param('nanoidLength', 0, 16)) || 16))
      return out([Array.from({ length: count }, () => ({ json: generate(type, r, { alphabet, length }), pairedItem: { item: 0 } }))])
    }
    return out([input0(ctx).map((it, i) => derive(it, i, it.json))])
  },
}

export const CORE_EXECUTORS: Record<string, ItemsNodeExecutor> = {
  'core.code': codeNode,
  'core.httpRequest': httpRequestNode,
  'core.graphql': graphqlNode,
  'core.rssFeedRead': rssFeedReadNode,
  'core.emailSend': emailSendNode,
  'core.debugHelper': debugHelperNode,
}
