import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { acceptSuggestion, getTransaction, linkRecords, unlinkRecord, type LinkItem } from '@/lib/finance/bank-reconciliation/transactions'
import { LINK_TARGETS, type BankLinkTarget } from '@/lib/finance/bank-reconciliation/types'
import { fail, isUuid, jsonBody, text } from '@/lib/finance/bank-reconciliation/http'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

function items(raw: unknown): LinkItem[] | null {
  if (!Array.isArray(raw) || !raw.length || raw.length > 200) return null
  const out: LinkItem[] = []
  for (const r of raw) {
    if (!r || typeof r !== 'object') return null
    const { type, id, amountPaise } = r as Record<string, unknown>
    if (typeof type !== 'string' || !LINK_TARGETS.includes(type as BankLinkTarget)) return null
    if (typeof id !== 'string' || !id || id.length > 120) return null
    if (amountPaise !== undefined && amountPaise !== null && !(Number.isSafeInteger(amountPaise) && (amountPaise as number) > 0)) return null
    out.push({ type: type as BankLinkTarget, id, amountPaise: (amountPaise as number | null | undefined) ?? null })
  }
  return out
}

// POST — { records: [{ type, id, amountPaise? }], note? } links records (an open bill, type 'expense', is paid by
// the link); { accept: true } takes the stored suggestion. Linking the same record again changes nothing.
export async function POST(request: NextRequest, { params }: Ctx) {
  const admin = await requireAdminScope(request, 'financial:write')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  if (!isUuid(id)) return fail('not_found')
  const b = await jsonBody(request)
  if (!b) return fail('invalid_body')
  let result
  if (b.accept === true) result = await acceptSuggestion(id, admin.adminId)
  else {
    const list = items(b.records)
    if (!list) return fail('invalid_body')
    result = await linkRecords(id, list, admin.adminId, text(b.note, 500))
  }
  return result.ok ? NextResponse.json(await getTransaction(id)) : fail(result.error)
}

// DELETE ?matchId= — removes one link (and a bill payment the link recorded).
export async function DELETE(request: NextRequest, { params }: Ctx) {
  const admin = await requireAdminScope(request, 'financial:write')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  const matchId = request.nextUrl.searchParams.get('matchId')
  if (!isUuid(id) || !isUuid(matchId)) return fail('not_found')
  return (await unlinkRecord(id, matchId)) ? NextResponse.json(await getTransaction(id)) : fail('not_found')
}
