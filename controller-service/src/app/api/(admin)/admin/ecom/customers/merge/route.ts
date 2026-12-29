import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { controllerHostRefusal, controllerSessionOf } from '@/lib/controller-auth/gate'
import { hasScope } from '@/lib/auth/scopes'
import { parseBody } from '@/lib/shared/validate'
import { mergeCustomers, mergePreview } from '@controller/lib/customers/merge'

export const dynamic = 'force-dynamic'

// Merge a customer found twice: GET ?main=&other= shows what moves, POST does it. The other's mail is typed to confirm;
// on the controller host the middleware asks for a fresh step-up first. Logged, and undone at merges/[id]/undo.

const Pair = z.object({ main: z.string().uuid(), other: z.string().uuid() })
const Body = Pair.extend({ name: z.string().trim().min(1).max(255).nullable(), confirm: z.string().trim().min(1).max(320) })

async function gate(request: NextRequest, scope: string) {
  const refused = await controllerHostRefusal(request)
  if (refused) return refused
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, scope)) return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  return admin
}

export async function GET(request: NextRequest) {
  const admin = await gate(request, 'ecom_customers:read')
  if (admin instanceof NextResponse) return admin
  const q = request.nextUrl.searchParams
  const pair = Pair.safeParse({ main: q.get('main'), other: q.get('other') })
  if (!pair.success) return NextResponse.json({ error: 'badPair' }, { status: 400 })
  const preview = await mergePreview(pair.data.main, pair.data.other)
  if (!preview) return NextResponse.json({ error: 'notFound' }, { status: 404 })
  return NextResponse.json(preview)
}

export async function POST(request: NextRequest) {
  const admin = await gate(request, 'ecom_customers:write')
  if (admin instanceof NextResponse) return admin
  const parsed = parseBody(Body, await request.json().catch(() => null))
  if (!parsed.ok) return parsed.response
  const { main, other, name, confirm } = parsed.data

  const preview = await mergePreview(main, other)
  if (!preview) return NextResponse.json({ error: 'notFound' }, { status: 404 })
  if (confirm.toLowerCase() !== preview.other.email.trim().toLowerCase()) return NextResponse.json({ error: 'confirmMismatch' }, { status: 400 })

  const session = await controllerSessionOf(request).catch(() => null)
  const actor = { id: session?.userId ?? null, email: session?.email ?? admin.email ?? null }
  const result = await mergeCustomers(main, other, { name, actor, request })
  if (result.ok) return NextResponse.json(result)
  const status = result.error === 'notFound' ? 404 : result.error === 'nameInvalid' ? 400 : 409
  return NextResponse.json(result, { status })
}
