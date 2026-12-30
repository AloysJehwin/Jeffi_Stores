import { vi } from 'vitest'

// A fake eBay for tests: routes by method and path, answers in eBay's documented form, records every call.

export interface FakeCall {
  method: string
  url: URL
  headers: Record<string, string>
  body: any
  text: string
}

type Handler = (call: FakeCall) => { status?: number; body?: unknown; headers?: Record<string, string> } | unknown

export interface FakeEbay {
  calls: FakeCall[]
  on(method: string, path: string | RegExp, handler: Handler): FakeEbay
  callsTo(method: string, path: string | RegExp): FakeCall[]
}

const matches = (p: string | RegExp, path: string) => (typeof p === 'string' ? path === p : p.test(path))

export function fakeEbay(): FakeEbay {
  const routes: { method: string; path: string | RegExp; handler: Handler }[] = []
  const calls: FakeCall[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init: RequestInit = {}) => {
      const url = new URL(input)
      const headers: Record<string, string> = {}
      for (const [k, v] of Object.entries((init.headers ?? {}) as Record<string, string>)) headers[k.toLowerCase()] = v
      const text = typeof init.body === 'string' ? init.body : ''
      let body: any = text
      if (headers['content-type']?.includes('json')) body = text ? JSON.parse(text) : null
      else if (headers['content-type']?.includes('form')) body = Object.fromEntries(new URLSearchParams(text))
      const call = { method: (init.method ?? 'GET').toUpperCase(), url, headers, body, text }
      calls.push(call)
      const route = [...routes].reverse().find(r => r.method === call.method && matches(r.path, url.pathname))
      if (!route) return new Response(JSON.stringify({ errors: [{ errorId: 2002, message: `no fake for ${call.method} ${url.pathname}` }] }), { status: 404 })
      const out = route.handler(call) as any
      const wrapped = out && typeof out === 'object' && ('status' in out || 'body' in out) && Object.keys(out).every(k => ['status', 'body', 'headers'].includes(k))
      const status = wrapped ? (out.status ?? 200) : 200
      const payload = wrapped ? out.body : out
      return new Response(payload == null ? null : typeof payload === 'string' ? payload : JSON.stringify(payload), {
        status,
        headers: { 'content-type': 'application/json', ...(wrapped ? out.headers : {}) },
      })
    })
  )
  const api: FakeEbay = {
    calls,
    on(method, path, handler) {
      routes.push({ method: method.toUpperCase(), path, handler })
      return api
    },
    callsTo(method, path) {
      return calls.filter(c => c.method === method.toUpperCase() && matches(path, c.url.pathname))
    },
  }
  return api
}

/** The token answers eBay gives (documented form). */
export function withTokens(fake: FakeEbay, opts: { refreshEnded?: boolean } = {}): FakeEbay {
  return fake.on('POST', '/identity/v1/oauth2/token', c => {
    if (c.body.grant_type === 'authorization_code')
      return { access_token: 'v^1.1#user-access', expires_in: 7200, refresh_token: 'v^1.1#refresh', refresh_token_expires_in: 47304000, token_type: 'User Access Token' }
    if (c.body.grant_type === 'refresh_token') {
      if (opts.refreshEnded) return { status: 400, body: { error: 'invalid_grant', error_description: 'the provided authorization refresh token is invalid or was issued to another client' } }
      return { access_token: 'v^1.1#user-access-2', expires_in: 7200, token_type: 'User Access Token' }
    }
    return { access_token: 'v^1.1#app-access', expires_in: 7200, token_type: 'Application Access Token' }
  })
}

export const connectedFields = (over: Record<string, string> = {}) => ({
  client_id: 'Store-App-PRD-1234',
  client_secret: 'PRD-secret',
  ru_name: 'Store-Store-App-PRD-abcd',
  sites: 'EBAY_US,EBAY_DE',
  refresh_token: 'v^1.1#refresh',
  refresh_token_expires_at: '2028-06-01T00:00:00.000Z',
  ...over,
})
