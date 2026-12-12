import { vi } from 'vitest'

type Handler = (url: string, init?: RequestInit) => unknown
/** Stubs fetch with a route table: the first key contained in "METHOD url" answers with its value (or function result). */
export function stubFetch(routes: Record<string, unknown | Handler>, status: Record<string, number> = {}) {
  const calls: { url: string; method: string; body?: unknown }[] = []
  const fn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const method = (init?.method ?? 'GET').toUpperCase()
    calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : undefined })
    const key = Object.keys(routes).find(k => `${method} ${url}`.includes(k))
    const raw = key ? routes[key] : {}
    const data = typeof raw === 'function' ? (raw as Handler)(url, init) : raw
    return { ok: !(key && (status[key] ?? 200) >= 400), status: key ? (status[key] ?? 200) : 200, json: async () => data } as Response
  })
  vi.stubGlobal('fetch', fn)
  return calls
}

export const warehouse = (over: Record<string, unknown> = {}) => ({
  id: 'w1', name: 'Main', code: 'MAIN', address: '1 Road', address_line2: null, contact_name: null, phone: '9876543210', email: null,
  city: 'Delhi', state: 'Delhi', pincode: '110001', country: 'India', gstin: null, is_default: true, is_active: true,
  opens_at: null, closes_at: null, cutoff_time: null, working_days: [1, 2, 3], created_at: '', updated_at: '',
  providers: [{ id: 'p1', warehouse_id: 'w1', provider: 'delhivery', remote_name: 'Main', remote_id: null, status: 'synced', last_error: null, attempts: 1, synced_at: null }],
  product_count: 3, open_order_count: 2, bin_count: 1, ...over,
})
