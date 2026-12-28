import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { listTransactions } from '@/lib/finance/bank-reconciliation/transactions'
import { joinFilterValues, splitFilterValues } from '@jeffi/list-filters'
import { BANK_CHANNELS, MATCH_STATUSES } from '@/lib/finance/bank-reconciliation/types'
import { isIsoDate } from '@/lib/finance/bank-reconciliation/normalize'
import { fail, isUuid } from '@/lib/finance/bank-reconciliation/http'

export const dynamic = 'force-dynamic'

// GET — bank lines, newest first. Filters: accountId, importId, from, to, status (or open), direction (in | out),
// channel, q (narration, UTR, counterparty or an amount), page, pageSize. Status and channel take several values,
// pipe-joined (a comma reads the same).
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
  const status = splitFilterValues(sp.get('status'), { commas: true })
  if (status.some(s => s !== 'open' && !(MATCH_STATUSES as readonly string[]).includes(s))) return fail('status_invalid')
  const direction = sp.get('direction')
  if (direction && direction !== 'in' && direction !== 'out') return fail('direction_invalid')
  const channel = splitFilterValues(sp.get('channel'), { commas: true })
  if (channel.some(c => !(BANK_CHANNELS as readonly string[]).includes(c))) return fail('channel_invalid')
  return NextResponse.json(
    await listTransactions({
      accountId,
      importId,
      from,
      to,
      status: joinFilterValues(status) || null,
      direction: (direction as 'in' | 'out' | null) || null,
      channel: joinFilterValues(channel) || null,
      q: sp.get('q'),
      page: Number(sp.get('page')) || 1,
      pageSize: Number(sp.get('pageSize')) || 50,
    })
  )
}
