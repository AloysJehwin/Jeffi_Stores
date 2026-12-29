import { NextResponse } from 'next/server'
import { matchMyntraRoute, type MyntraCallKind } from './myntra-push'
import { MAX_PUSH_BYTES, handleMarketplacePush, readCapped } from './push-handler'

// Myntra calls REST paths under the base URL the store gives it ({store}/api/webhooks/myntra, or the
// bare store host through storefront rewrites) and reads its own reply shape. The call is wrapped and
// goes through the normal push handler (token, IP allowlist, store-then-process).

const OK: Record<Exclude<MyntraCallKind, 'invoice.download'>, [number, string]> = {
  'order.create': [1006, 'Order created successfully.'],
  'order.event': [1008, 'Order updated successfully'],
  'packet.event': [1008, 'Order updated successfully'],
  'return.create': [1006, 'Return Created Successfully'],
  'return.update': [1008, 'Return Updated Successfully'],
  'inventory.failure': [1001, 'Inventory updated successfully'],
}

const reply = (statusCode: number, statusMessage: string, status: number) =>
  NextResponse.json({ statusCode, statusMessage, statusType: status < 300 ? 'SUCCESS' : 'ERROR' }, { status, headers: { 'Cache-Control': 'no-store' } })

/** "items[0].sku" style form fields as the JSON Myntra's other samples use. */
function fromForm(entries: Iterable<[string, unknown]>): Record<string, unknown> {
  const out: Record<string, any> = {}
  for (const [key, value] of entries) {
    const m = key.match(/^(\w+)\[(\d{1,3})\](?:\.(\w+))?$/)
    if (!m) {
      out[key] = value
      continue
    }
    const list = Array.isArray(out[m[1]]) ? out[m[1]] : (out[m[1]] = [])
    if (m[3]) (list[Number(m[2])] ??= {})[m[3]] = value
    else list[Number(m[2])] = value
  }
  return out
}

async function parseBody(raw: string, type: string): Promise<unknown> {
  if (!raw) return {}
  if (type.includes('x-www-form-urlencoded')) return fromForm(new URLSearchParams(raw))
  if (type.includes('multipart/form-data')) return fromForm((await new Response(raw, { headers: { 'content-type': type } }).formData()).entries())
  return JSON.parse(raw)
}

export async function handleMyntraCallback(request: Request, path: string[]): Promise<Response> {
  // The bare base URL takes a plain JSON push (and nothing else).
  if (!path.length) return request.method === 'POST' ? handleMarketplacePush('myntra', request) : reply(3002, 'Method not allowed', 405)
  const call = matchMyntraRoute(request.method, path)
  if (!call) return reply(3002, 'Unknown endpoint', 404)
  // Marketplace orders are never invoiced to the buyer by us.
  if (call.kind === 'invoice.download') return reply(500, 'No Invoice to download for this Order', 500)

  const create = call.kind === 'order.create' || call.kind === 'return.create'
  const failed = create ? 3001 : 3002
  const raw = await readCapped(request, MAX_PUSH_BYTES)
  if (raw == null) return reply(failed, 'Payload too large', 413)
  let body: unknown
  try {
    body = await parseBody(raw, request.headers.get('content-type') ?? '')
  } catch {
    return reply(failed, 'Invalid body', 400)
  }
  const headers = new Headers(request.headers)
  headers.delete('content-length')
  headers.set('content-type', 'application/json')
  const res = await handleMarketplacePush('myntra', new Request(request.url, { method: 'POST', headers, body: JSON.stringify({ myntra: { ...call, body } }) }))
  if (res.ok) return reply(...OK[call.kind], 200)
  const error = (await res.json().catch(() => null))?.error
  // A store we could not write for is Myntra's 500, so it sends the call again.
  return reply(failed, String(error ?? 'Error'), res.status === 503 ? 500 : res.status)
}
