import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { bankSummary } from '@/lib/finance/bank-reconciliation/summary'
import { isIsoDate } from '@/lib/finance/bank-reconciliation/normalize'
import { fail, isUuid } from '@/lib/finance/bank-reconciliation/http'

export const dynamic = 'force-dynamic'

// GET — matched share, unmatched money in and out, last statement day and a per-month view (?accountId, from, to).
export async function GET(request: NextRequest) {
  const admin = await requireAdminScope(request, 'financial:read')
  if (admin instanceof NextResponse) return admin
  const sp = request.nextUrl.searchParams
  const accountId = sp.get('accountId')
  if (accountId && !isUuid(accountId)) return fail('account_not_found')
  const from = sp.get('from')
  const to = sp.get('to')
  if ((from && !isIsoDate(from)) || (to && !isIsoDate(to)) || (from && to && from > to)) return fail('date_invalid')
  return NextResponse.json(await bankSummary({ accountId, from, to }))
}
