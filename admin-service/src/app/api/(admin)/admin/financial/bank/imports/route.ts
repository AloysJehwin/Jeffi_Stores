import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { listImports } from '@/lib/finance/bank-reconciliation/imports'
import { fail, isUuid } from '@/lib/finance/bank-reconciliation/http'

export const dynamic = 'force-dynamic'

// GET — statements imported, newest first (?accountId= for one account).
export async function GET(request: NextRequest) {
  const admin = await requireAdminScope(request, 'financial:read')
  if (admin instanceof NextResponse) return admin
  const accountId = request.nextUrl.searchParams.get('accountId')
  if (accountId && !isUuid(accountId)) return fail('account_not_found')
  return NextResponse.json({ imports: await listImports(accountId) })
}
