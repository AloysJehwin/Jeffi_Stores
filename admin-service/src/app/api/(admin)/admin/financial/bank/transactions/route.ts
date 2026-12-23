import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { listTransactions } from '@/lib/finance/bank-reconciliation/transactions'
import { BANK_CHANNELS, MATCH_STATUSES, type BankMatchStatus } from '@/lib/finance/bank-reconciliation/types'
import { isIsoDate } from '@/lib/finance/bank-reconciliation/normalize'
import { fail, isUuid } from '@/lib/finance/bank-reconciliation/http'

export const dynamic = 'force-dynamic'

// GET — bank lines, newest first. Filters: accountId, importId, from, to, status (or open), direction (in | out),
// channel, q (narration, UTR, counterparty or an amount), page, pageSize.
export async function GET(request: NextRequest) {
  const admin = await requireAdminScope(request, 'financial:read')
  if (admin instanceof NextResponse) return admin
  const sp = request.nextUrl.searchParams
  const accountId = sp.get('accountId')
  const importId = sp.get('importId')
  if ((accountId && !isUuid(accountId)) || (importId && !isUuid(importId))) return fail('not_found')
  const from = sp.get('from')
  const to = sp.get('to')
  if ((from && !isIsoDate(from)) || (to && !isIsoDate(to)) || (from && to && from > to)) return fail('date_invalid')
  const status = sp.get('status')
  if (status && status !== 'open' && !(MATCH_STATUSES as readonly string[]).includes(status)) return fail('status_invalid')
  const direction = sp.get('direction')
  if (direction && direction !== 'in' && direction !== 'out') return fail('direction_invalid')
  const channel = sp.get('channel')
  if (channel && !(BANK_CHANNELS as readonly string[]).includes(channel)) return fail('channel_invalid')
  return NextResponse.json(
    await listTransactions({
      accountId,
      importId,
      from,
      to,
      status: (status as BankMatchStatus | 'open' | null) || null,
      direction: (direction as 'in' | 'out' | null) || null,
      channel,
      q: sp.get('q'),
      page: Number(sp.get('page')) || 1,
      pageSize: Number(sp.get('pageSize')) || 50,
    })
  )
}
