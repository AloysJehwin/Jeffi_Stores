// A JSON call to any admin endpoint; never throws, `error` is the readable message.
export interface CallResult<T = any> {
  ok: boolean
  status: number
  data: T
  error: string | null
  /** Set when `error` is our own English fallback, so a screen can translate it. */
  code?: 'forbidden' | 'failed' | 'network'
}

export async function call<T = any>(url: string, method: 'GET' | 'POST' | 'PATCH' = 'GET', body?: unknown): Promise<CallResult<T>> {
  try {
    const r = await fetch(url, { method, headers: body === undefined ? undefined : { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body), cache: 'no-store' })
    const data = await r.json().catch(() => ({}))
    const code = r.ok || data?.error ? undefined : r.status === 403 ? 'forbidden' : 'failed'
    return { ok: r.ok, status: r.status, data, error: r.ok ? null : data?.error || (code === 'forbidden' ? 'You do not have permission for that' : 'Something went wrong'), code }
  } catch {
    return { ok: false, status: 0, data: {} as T, error: 'Network problem, try again', code: 'network' }
  }
}
