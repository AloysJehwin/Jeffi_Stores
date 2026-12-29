import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { controllerHostRefusal } from '@/lib/controller-auth/gate'
import { hasScope } from '@/lib/auth/scopes'
import { parseBody } from '@/lib/shared/validate'
import { mergeCustomers, mergePreview } from '@controller/lib/customers/merge'
import { mergeGate } from '@controller/lib/customers/merge-access'

export const dynamic = 'force-dynamic'

// Merge a customer found twice: GET ?main=&other= shows what moves, POST does it (founder and platform admins only,
// lib/customers/merge-access). The other's mail is typed to confirm; on the controller host the middleware asks for a
// fresh step-up first. Logged, and undone at merges/[id]/undo.

const Pair = z.object({ main: z.string().uuid(), other: z.string().uuid() })
const Body = Pair.extend({ name: z.string().trim().min(1).max(255).nullable(), confirm: z.string().trim().min(1).max(320) })

export async function GET(request: NextRequest) {
  const refused = await controllerHostRefusal(request)
  if (refused) return refused
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'ecom_customers:read')) return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  const q = request.nextUrl.searchParams
  const pair = Pair.safeParse({ main: q.get('main'), other: q.get('other') })
  if (!pair.success) return NextResponse.json({ error: 'badPair' }, { status: 400 })
  const preview = await mergePreview(pair.data.main, pair.data.other)
  if (!preview) return NextResponse.json({ error: 'notFound' }, { status: 404 })
  return NextResponse.json(preview)
}

export async function POST(request: NextRequest) {
  const actor = await mergeGate(request)
  if (actor instanceof Response) return actor
  const parsed = parseBody(Body, await request.json().catch(() => null))
  if (!parsed.ok) return parsed.response
  const { main, other, name, confirm } = parsed.data

  const preview = await mergePreview(main, other)
  if (!preview) return NextResponse.json({ error: 'notFound' }, { status: 404 })
  if (confirm.toLowerCase() !== preview.other.email.trim().toLowerCase()) return NextResponse.json({ error: 'confirmMismatch' }, { status: 400 })

  const result = await mergeCustomers(main, other, { name, actor, request })
  if (result.ok) return NextResponse.json(result)
  const status = result.error === 'notFound' ? 404 : result.error === 'nameInvalid' ? 400 : 409
  return NextResponse.json(result, { status })
}
