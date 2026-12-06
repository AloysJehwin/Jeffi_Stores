import { NextRequest, NextResponse } from 'next/server'
import { authenticateBusiness } from '@/lib/auth/jwt'
import { revokeSession } from '@/lib/auth/auth-sessions'
import { queryOne } from '@/lib/shared/db'
import { withApiErrors } from '@storefront/lib/api-messages'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

interface Params {
  params: Promise<{ id: string }>
}

// Revoke one of the caller's own business sessions. Ownership-checked: the target
// row's principal must match the authenticated business account.
async function post(request: NextRequest, { params }: Params) {
  const { id } = await params
  const auth = await authenticateBusiness(request)
  if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const row = await queryOne<{ principal_type: string; principal_id: string }>(
    `SELECT principal_type, principal_id FROM auth_sessions WHERE id = $1`,
    [id]
  )
  if (!row) return NextResponse.json({ error: 'Session not found' }, { status: 404 })
  if (row.principal_type !== 'business' || row.principal_id !== auth.userId) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  await revokeSession(id)
  return NextResponse.json({ success: true })
}

export const POST = withApiErrors(post)
