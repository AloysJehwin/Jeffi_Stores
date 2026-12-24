import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { createExpenseFromLine, getTransaction } from '@/lib/finance/bank-reconciliation/transactions'
import { fail, isUuid, jsonBody, rupeesToPaise, text } from '@/lib/finance/bank-reconciliation/http'

export const dynamic = 'force-dynamic'

// POST — { supplierName, description?, gstin?, tax? (rupees), notes? } records an unmatched debit as a paid expense and links it.
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdminScope(request, 'financial:write')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  if (!isUuid(id)) return fail('not_found')
  const b = await jsonBody(request)
  if (!b) return fail('invalid_body')
  const tax = rupeesToPaise(b.tax)
  if (Number.isNaN(tax)) return fail('tax_invalid')
  const result = await createExpenseFromLine(
    id,
    { supplierName: text(b.supplierName, 255) ?? '', description: text(b.description, 1000), gstin: text(b.gstin, 20), taxPaise: tax ?? 0, notes: text(b.notes, 1000) },
    admin.adminId
  )
  if (!result.ok) return fail(result.error)
  return NextResponse.json({ expenseId: result.expenseId, expenseNumber: result.expenseNumber, line: await getTransaction(id) }, { status: 201 })
}
