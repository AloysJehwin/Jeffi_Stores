import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { controllerHostRefusal, controllerSessionOf } from '@/lib/controller-auth/gate'
import { hasScope } from '@/lib/auth/scopes'
import { undoMerge } from '@controller/lib/customers/merge'

export const dynamic = 'force-dynamic'

// The way back from a customer merge: what moved goes back, the merged customer signs in as itself again. Logged.
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const refused = await controllerHostRefusal(request)
  if (refused) return refused
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'ecom_customers:write')) return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  const { id } = await params
  if (!z.string().uuid().safeParse(id).success) return NextResponse.json({ error: 'notFound' }, { status: 404 })
  const session = await controllerSessionOf(request).catch(() => null)
  const actor = { id: session?.userId ?? null, email: session?.email ?? admin.email ?? null }
  const result = await undoMerge(id, { actor, request })
  if (result.ok) return NextResponse.json(result)
  return NextResponse.json(result, { status: result.error === 'notFound' ? 404 : 409 })
}
