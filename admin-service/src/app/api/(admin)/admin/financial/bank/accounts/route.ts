import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { listSupportedBanks } from '@/lib/finance/bank-statements'
import { createAccount, listAccounts, normalizeAccountInput } from '@/lib/finance/bank-reconciliation/accounts'
import { fail, jsonBody, rupeesToPaise, text } from '@/lib/finance/bank-reconciliation/http'

export const dynamic = 'force-dynamic'

// GET — the store's bank accounts and the banks whose statements can be read.
export async function GET(request: NextRequest) {
  const admin = await requireAdminScope(request, 'financial:read')
  if (admin instanceof NextResponse) return admin
  const includeArchived = request.nextUrl.searchParams.get('archived') === '1'
  return NextResponse.json({ accounts: await listAccounts({ includeArchived }), banks: listSupportedBanks() })
}

// POST — add an account by hand. Only the last four digits of the number are kept.
export async function POST(request: NextRequest) {
  const admin = await requireAdminScope(request, 'financial:write')
  if (admin instanceof NextResponse) return admin
  const b = await jsonBody(request)
  if (!b) return fail('invalid_body')
  const opening = rupeesToPaise(b.openingBalance)
  if (Number.isNaN(opening)) return fail('amount_invalid')
  const n = normalizeAccountInput({
    bankCode: text(b.bankCode, 32) ?? undefined,
    bankName: text(b.bankName, 120) ?? undefined,
    last4: text(b.last4, 34),
    ifsc: text(b.ifsc, 11),
    nickname: text(b.nickname, 60),
    holder: text(b.holder, 120),
    currency: text(b.currency, 3),
    openingBalancePaise: opening ?? 0,
    openingBalanceDate: text(b.openingBalanceDate, 10),
  })
  if (!n.ok) return fail(n.error)
  const id = await createAccount(n.value, admin.adminId)
  return NextResponse.json({ id }, { status: 201 })
}
