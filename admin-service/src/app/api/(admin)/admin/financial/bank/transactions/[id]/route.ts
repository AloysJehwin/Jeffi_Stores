import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { getTransaction, updateLine } from '@/lib/finance/bank-reconciliation/transactions'
import { fail, isUuid, jsonBody } from '@/lib/finance/bank-reconciliation/http'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

// GET — one line with its links.
export async function GET(request: NextRequest, { params }: Ctx) {
  const admin = await requireAdminScope(request, 'financial:read')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  if (!isUuid(id)) return fail('not_found')
  const line = await getTransaction(id)
  return line ? NextResponse.json(line) : fail('not_found')
}

// PATCH — { ignored?: boolean, category?: string | null, note?: string | null }.
export async function PATCH(request: NextRequest, { params }: Ctx) {
  const admin = await requireAdminScope(request, 'financial:write')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  if (!isUuid(id)) return fail('not_found')
  const b = await jsonBody(request)
  if (!b) return fail('invalid_body')
  const patch: { ignored?: boolean; category?: string | null; note?: string | null } = {}
  if ('ignored' in b) {
    if (typeof b.ignored !== 'boolean') return fail('invalid_body')
    patch.ignored = b.ignored
  }
  if ('category' in b) {
    if (b.category !== null && typeof b.category !== 'string') return fail('category_invalid')
    patch.category = (b.category as string | null) || null
  }
  if ('note' in b) {
    if (b.note !== null && typeof b.note !== 'string') return fail('invalid_body')
    patch.note = b.note as string | null
  }
  if (!Object.keys(patch).length) return fail('invalid_body')
  const result = await updateLine(id, patch, admin.adminId)
  return result.ok ? NextResponse.json(await getTransaction(id)) : fail(result.error)
}
