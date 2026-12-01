// A JSON call to any admin endpoint; never throws, `error` is the readable message.
export interface CallResult<T = any> {
  ok: boolean
  status: number
  data: T
  error: string | null
}

export async function call<T = any>(url: string, method: 'GET' | 'POST' | 'PATCH' = 'GET', body?: unknown): Promise<CallResult<T>> {
  try {
    const r = await fetch(url, { method, headers: body === undefined ? undefined : { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body), cache: 'no-store' })
    const data = await r.json().catch(() => ({}))
    return { ok: r.ok, status: r.status, data, error: r.ok ? null : data?.error || (r.status === 403 ? 'You do not have permission for that' : 'Something went wrong') }
  } catch {
    return { ok: false, status: 0, data: {} as T, error: 'Network problem, try again' }
  }
}
