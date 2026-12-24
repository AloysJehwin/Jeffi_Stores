import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { undoImport } from '@/lib/finance/bank-reconciliation/imports'
import { fail, isUuid } from '@/lib/finance/bank-reconciliation/http'

export const dynamic = 'force-dynamic'

// DELETE — undo an import: its lines nobody linked, categorised or ignored are removed, the rest stay.
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdminScope(request, 'financial:write')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  if (!isUuid(id)) return fail('not_found')
  const result = await undoImport(id, admin.adminId)
  return typeof result === 'string' ? fail(result) : NextResponse.json(result)
}
