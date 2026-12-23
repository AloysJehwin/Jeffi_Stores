import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { reconcile } from '@/lib/finance/bank-reconciliation/engine'
import { fail, isUuid, jsonBody } from '@/lib/finance/bank-reconciliation/http'

export const dynamic = 'force-dynamic'

// POST — { accountId? } runs matching again over open lines. Safe to repeat: nothing is linked twice.
export async function POST(request: NextRequest) {
  const admin = await requireAdminScope(request, 'financial:write')
  if (admin instanceof NextResponse) return admin
  const b = (await jsonBody(request)) ?? {}
  const accountId = b.accountId ?? null
  if (accountId !== null && !isUuid(accountId)) return fail('account_not_found')
  return NextResponse.json(await reconcile(accountId ? { accountId } : {}))
}
