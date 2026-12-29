import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { controllerHostRefusal, controllerSessionOf } from '@/lib/controller-auth/gate'
import { hasScope } from '@/lib/auth/scopes'
import { parseBody } from '@/lib/shared/validate'
import { controllerApi } from '@/lib/i18n/api-text'
import { deleteCustomer, deletePreview } from '@controller/lib/customers/delete'

export const dynamic = 'force-dynamic'

// Delete a pay-per-use customer (a Showcase site, Messaging or Documents without a store): GET shows what goes and what
// stays, POST does it. Stores are deprovisioned instead. On the controller host the middleware asks for a fresh step-up
// before the POST; the name typed and, with money in the wallet, its amount are checked again here. Logged in the
// controller's audit log (lib/customers/delete.ts). Running it again finishes a run that stopped halfway.

const Body = z.object({ confirm: z.string().trim().min(1).max(63), walletAckInr: z.number().nonnegative().nullable().optional() })

async function gate(request: NextRequest, scope: string) {
  const refused = await controllerHostRefusal(request)
  if (refused) return refused
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, scope)) return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  return admin
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await gate(request, 'ecom_customers:read')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  const preview = await deletePreview(id)
  if (!preview) return NextResponse.json({ error: await controllerApi('tenantNotFound') }, { status: 404 })
  return NextResponse.json(preview)
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await gate(request, 'ecom_customers:write')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  const parsed = parseBody(Body, await request.json().catch(() => null))
  if (!parsed.ok) return parsed.response

  const preview = await deletePreview(id)
  if (!preview) return NextResponse.json({ error: await controllerApi('tenantNotFound') }, { status: 404 })
  if (parsed.data.confirm !== preview.slug) return NextResponse.json({ error: 'nameMismatch' }, { status: 400 })

  const session = await controllerSessionOf(request).catch(() => null)
  const actor = { id: session?.userId ?? null, email: session?.email ?? admin.email ?? null }
  const result = await deleteCustomer(id, { actor, walletAckInr: parsed.data.walletAckInr ?? null, request })
  if (result.ok) return NextResponse.json(result)
  if (result.error === 'notFound') return NextResponse.json({ error: await controllerApi('tenantNotFound') }, { status: 404 })
  return NextResponse.json(result, { status: result.error === 'stepFailed' ? 500 : 409 })
}
