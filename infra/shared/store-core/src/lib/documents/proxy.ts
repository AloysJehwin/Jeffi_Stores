import { NextRequest, NextResponse } from 'next/server'
import { createHmac } from 'node:crypto'
import { authenticateAdmin, authenticateAnyUser } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { messagingTenant } from '@/lib/messaging/library'
import { fromPortal } from '@/lib/orders/order-owner'
import { resilientFetch } from '@jeffi/resilience'

// Invoice / quotation / purchase-order APIs live in document-service. These Next routes keep their
// URLs (same-origin cookie auth), authenticate here, then forward with the admin's identity in the
// service token. Response status/headers/body are streamed back as-is.
const DOCUMENTS_URL = (process.env.DOCUMENTS_URL || 'http://localhost:3102').replace(/\/$/, '')

function token(claims: Record<string, unknown>) {
  const secret = process.env.SERVICE_AUTH_SECRET
  if (!secret) throw new Error('SERVICE_AUTH_SECRET is not set')
  const payload = JSON.stringify({ service: 'platform', internal: true, ...claims, exp: Math.floor(Date.now() / 1000) + 60 })
  const sig = createHmac('sha256', secret).update(payload).digest()
  return `${Buffer.from(payload).toString('base64url')}.${sig.toString('base64url')}`
}

// Jeffi Stores is the tenant on the platform hosts (document-service serves it from the main DB); a store host whose
// store can't be resolved throws instead of becoming the platform.
async function tenantClaims() {
  const tenant = await messagingTenant()
  return { tenantId: tenant.tenantId, tenantSlug: tenant.slug }
}

/** Server-side call to document-service as the given identity (GET by default, following redirects for stored PDFs). */
export async function docServiceFetch(path: string, claims: Record<string, unknown>, init: { method?: string; body?: unknown } = {}): Promise<Response> {
  const body = init.body === undefined ? undefined : JSON.stringify(init.body)
  return resilientFetch('documents', `${DOCUMENTS_URL}${path}`, {
    method: init.method ?? 'GET',
    headers: {
      authorization: `Bearer ${token({ ...(await tenantClaims()), ...claims })}`,
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body,
    cache: 'no-store',
  }, { timeoutScope: 'headers' })
}

async function forward(request: NextRequest, path: string, claims: Record<string, unknown>): Promise<NextResponse> {
  const tenant = await tenantClaims()
  const url = new URL(request.url)
  const body = request.method === 'GET' || request.method === 'HEAD' ? undefined : await request.text()
  const res = await resilientFetch('documents', `${DOCUMENTS_URL}${path}${url.search}`, {
    method: request.method,
    headers: {
      authorization: `Bearer ${token({ ...tenant, ...claims })}`,
      ...(body ? { 'content-type': request.headers.get('content-type') || 'application/json' } : {}),
      // Draft-lock fence for stale tabs (document-service checks it on draft writes).
      ...(request.headers.get('x-draft-lock-epoch') ? { 'x-draft-lock-epoch': request.headers.get('x-draft-lock-epoch')! } : {}),
    },
    body: body || undefined,
    cache: 'no-store',
    redirect: 'manual',
  }, { timeoutScope: 'headers' })
  const headers = new Headers()
  for (const k of ['content-type', 'content-disposition', 'content-length', 'location']) {
    const v = res.headers.get(k)
    if (v) headers.set(k, v)
  }
  return new NextResponse(res.body, { status: res.status, headers })
}

/** Admin-authenticated proxy. `scope` mirrors what the handler used to check itself. */
export async function proxyAdminDocs(request: NextRequest, path: string, scope: string): Promise<NextResponse> {
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, scope)) return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  return forward(request, path, { adminId: admin.adminId, role: admin.role, scopes: admin.scopes })
}

/** Customer-or-admin proxy (the order invoice download). */
export async function proxyUserOrAdminDocs(request: NextRequest, path: string): Promise<NextResponse> {
  const admin = await authenticateAdmin(request)
  if (admin) return forward(request, path, { adminId: admin.adminId, role: admin.role, scopes: admin.scopes })
  const user = await authenticateAnyUser(request)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  return forward(request, path, { userId: user.userId, ...(fromPortal(user, request) && { portal: true }) })
}
