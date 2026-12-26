import { MarketplaceApiError, marketplaceRequest } from '../http'
import { EBAY_API_HOST, EBAY_ERRORS, EBAY_HOSTS, EBAY_PACE_PER_SECOND, EBAY_TEXT_ERRORS, type EbayEnv } from './config'
import { countCall } from './limits'

// Calls to eBay with the store's token: paced per store and API, 429/5xx retried with backoff (Retry-After
// honoured), one token refresh on a 401, and every refusal turned into a sentence staff can act on.
// Nothing here logs a body: orders carry the buyer's address.

export class EbayError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly codes: number[] = [],
    readonly rows: EbayRowError[] = []
  ) {
    super(message)
    this.name = 'EbayError'
  }
}

export interface EbayRowError {
  code: number | null
  message: string
  field?: string | null
}

type Obj = Record<string, any>
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)

/** eBay's `errors[]` (and `warnings[]`) out of a body. */
export function ebayErrorRows(body: unknown): EbayRowError[] {
  let o: unknown = body
  if (typeof body === 'string') {
    try {
      o = JSON.parse(body)
    } catch {
      return []
    }
  }
  if (!isObj(o)) return []
  const list = Array.isArray(o.errors) ? o.errors : []
  return list.filter(isObj).map(e => ({
    code: Number.isFinite(Number(e.errorId)) ? Number(e.errorId) : null,
    message: String(e.longMessage || e.message || ''),
    field: Array.isArray(e.parameters) ? (e.parameters.find((p: Obj) => isObj(p))?.value ?? null) : null,
  }))
}

/** One sentence for a row error: ours where we know the code, else eBay's own words. */
export function ebaySentence(row: Pick<EbayRowError, 'code' | 'message'>): string {
  if (row.code != null && EBAY_ERRORS[row.code]) return EBAY_ERRORS[row.code]
  for (const t of EBAY_TEXT_ERRORS) if (t.match.test(row.message)) return t.message
  const said = row.message.trim().replace(/\s+/g, ' ').slice(0, 300)
  return said ? `eBay says: ${said}` : 'eBay refused this without a reason. Try again, or check the listing at eBay.'
}

export function errorFromApi(e: MarketplaceApiError): EbayError {
  const rows = ebayErrorRows(e.body)
  if (e.status === 401) return new EbayError('eBay did not accept the sign-in. Connect eBay again in the settings.', 401, rows.map(r => r.code ?? 0))
  if (e.status === 403) return new EbayError('The eBay connection lacks a permission this needs. Connect eBay again and accept every permission.', 403, rows.map(r => r.code ?? 0))
  if (e.status === 429) return new EbayError('eBay\'s call limit for today is used up. It will be tried again later.', 429)
  if (e.status >= 500) return new EbayError('eBay is not answering right now. It will be tried again shortly.', e.status)
  const message = rows.length ? [...new Set(rows.map(ebaySentence))].join(' ') : ebaySentence({ code: null, message: '' })
  return new EbayError(message, e.status, rows.map(r => r.code ?? 0).filter(Boolean), rows)
}

export interface EbayCall {
  api: keyof typeof EBAY_API_HOST
  path: string
  method?: string
  query?: Record<string, string | number | undefined | null>
  body?: unknown
  headers?: Record<string, string>
  site?: string
  language?: string
}

export interface EbayClient {
  env: EbayEnv
  json<T = any>(call: EbayCall): Promise<T>
  /** Status and body, for bulk calls that answer 207 with a row per item. */
  raw(call: EbayCall): Promise<{ status: number; body: any; headers: Headers }>
  graphql<T = any>(input: { query: string; variables: Record<string, unknown>; site: string; operation: string }): Promise<T>
}

export interface EbayClientOptions {
  env: EbayEnv
  getToken: (force: boolean) => Promise<string>
  /** Store-specific key, so two stores never share a pace. */
  paceKey: string
  retryDelays?: number[]
  sleep?: (ms: number) => Promise<void>
  /** Calls per second per API family; 0 = no pacing (tests). */
  perSecond?: number
}

export function ebayUrl(env: EbayEnv, call: Pick<EbayCall, 'api' | 'path' | 'query'>): string {
  const host = EBAY_HOSTS[env][EBAY_API_HOST[call.api] ?? 'api']
  const url = new URL(`${host}${call.path}`)
  for (const [k, v] of Object.entries(call.query ?? {})) if (v != null && v !== '') url.searchParams.set(k, String(v))
  return url.toString()
}

export function ebayClient(opts: EbayClientOptions): EbayClient {
  const auth = { getToken: opts.getToken }
  const retry = { delays: opts.retryDelays, sleep: opts.sleep }

  const send = async (call: EbayCall) => {
    const headers: Record<string, string> = { ...call.headers }
    if (call.site) headers['X-EBAY-C-MARKETPLACE-ID'] = call.site
    if (call.language) headers['Content-Language'] = call.language
    countCall(opts.paceKey, call.api)
    try {
      return await marketplaceRequest({
        url: ebayUrl(opts.env, call),
        method: call.method ?? 'GET',
        headers,
        body: call.body,
        auth,
        paceKey: `${opts.paceKey}:${call.api}`,
        perSecond: opts.perSecond ?? EBAY_PACE_PER_SECOND,
        retry,
        timeoutMs: 60_000,
      })
    } catch (e) {
      if (e instanceof MarketplaceApiError) throw errorFromApi(e)
      throw e
    }
  }

  const parse = async (res: Response) => {
    const text = await res.text()
    if (!text) return null
    try {
      return JSON.parse(text)
    } catch {
      throw new EbayError('eBay answered with something that is not JSON. Try again later.', res.status)
    }
  }

  return {
    env: opts.env,
    async json(call) {
      return parse(await send(call))
    },
    async raw(call) {
      const res = await send(call)
      return { status: res.status, body: await parse(res), headers: res.headers }
    },
    async graphql({ query, variables, site, operation }) {
      let res: Response
      countCall(opts.paceKey, `graphql:${operation}`)
      try {
        res = await marketplaceRequest({
          url: EBAY_HOSTS[opts.env].graphql,
          method: 'POST',
          headers: { 'X-EBAY-C-MARKETPLACE-ID': site },
          body: { query, variables },
          auth,
          paceKey: `${opts.paceKey}:graphql:${operation}`,
          perSecond: opts.perSecond ?? EBAY_PACE_PER_SECOND,
          retry,
          timeoutMs: 60_000,
        })
      } catch (e) {
        if (e instanceof MarketplaceApiError) throw errorFromApi(e)
        throw e
      }
      const body = await parse(res)
      // HTTP 200 may still carry errors[].
      const errs = Array.isArray(body?.errors) ? body.errors.filter(isObj) : []
      if (errs.length) {
        const words = errs.map((x: Obj) => String(x.message ?? '')).filter(Boolean)
        throw new EbayError(words.length ? `eBay says: ${words.join(' ').slice(0, 300)}` : 'eBay refused this request.', 200)
      }
      return body?.data as any
    },
  }
}

/** The member of a GraphQL union answer; an error member becomes a sentence. */
export function unionResult<T = Obj>(node: unknown, wanted: string): T {
  if (!isObj(node)) throw new EbayError('eBay answered without a result. Try again later.', 200)
  if (node.__typename === wanted) return node as T
  const said = String(node.message ?? node.errorMessage ?? node.displayText ?? '').trim()
  throw new EbayError(said ? `eBay says: ${said.slice(0, 300)}` : `eBay could not do this (${String(node.__typename ?? 'unknown answer')}).`, 200)
}
