import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { normalizeAccountInput, removeAccount, setArchived, updateAccount } from '@/lib/finance/bank-reconciliation/accounts'
import { fail, isUuid, jsonBody, rupeesToPaise, text } from '@/lib/finance/bank-reconciliation/http'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

// PATCH — edit an account, or { archived: true|false } to hide or restore it.
export async function PATCH(request: NextRequest, { params }: Ctx) {
  const admin = await requireAdminScope(request, 'financial:write')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  if (!isUuid(id)) return fail('not_found')
  const b = await jsonBody(request)
  if (!b) return fail('invalid_body')
  if (typeof b.archived === 'boolean' && Object.keys(b).length === 1)
    return (await setArchived(id, b.archived)) ? NextResponse.json({ ok: true }) : fail('not_found')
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
  return (await updateAccount(id, n.value)) ? NextResponse.json({ ok: true }) : fail('not_found')
}

// DELETE — removes an account with no statement lines; one with history is archived instead.
export async function DELETE(request: NextRequest, { params }: Ctx) {
  const admin = await requireAdminScope(request, 'financial:write')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  if (!isUuid(id)) return fail('not_found')
  const result = await removeAccount(id)
  return result ? NextResponse.json({ result }) : fail('not_found')
}
