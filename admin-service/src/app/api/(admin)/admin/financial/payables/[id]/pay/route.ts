import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { requireStepUp } from '@/lib/auth/account-security'
import { hasScope } from '@/lib/auth/scopes'
import { queryOne, query } from '@/lib/shared/db'
import { z } from 'zod'
import { parseBody, zCurrency, zNonEmpty } from '@/lib/shared/validate'
import { adminApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

const postSchema = z.object({
  amount: zCurrency.refine(v => v > 0, { message: 'amount must be greater than 0' }),
  paymentMethod: zNonEmpty,
})

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  try {
    const admin = await authenticateAdmin(request)
    if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!hasScope(admin.role, admin.scopes, 'financial:write'))
      return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
    const stepUp = await requireStepUp(request, admin, 'payouts')
    if (stepUp) return stepUp

    const body = await request.json()
    const { amount, payment_date, payment_method, reference, notes } = body

    if (!amount || !payment_date) {
      return NextResponse.json({ error: 'amount and payment_date are required' }, { status: 400 })
    }

    const parsed = parseBody(
      postSchema,
      { amount: body.amount, paymentMethod: body.paymentMethod ?? body.payment_method },
      'POST /api/admin/financial/payables/[id]/pay'
    )
    if (!parsed.ok) return parsed.response

    const expense = await queryOne<{ id: string; total_amount: string; status: string }>(
      'SELECT id, total_amount, status FROM expenses WHERE id = $1',
      [id]
    )
    if (!expense) return NextResponse.json({ error: await adminApi('expenseNotFound') }, { status: 404 })

    await query(
      `INSERT INTO expense_payments (expense_id, amount, payment_date, payment_method, reference, notes)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [id, parseFloat(amount), payment_date, payment_method || null, reference || null, notes || null]
    )

    const paidResult = await queryOne<{ paid: string }>(
      'SELECT COALESCE(SUM(amount), 0) AS paid FROM expense_payments WHERE expense_id = $1',
      [id]
    )
    const paid = parseFloat(paidResult?.paid || '0')
    const total = parseFloat(expense.total_amount)
    const newStatus = paid >= total ? 'paid' : paid > 0 ? 'partial' : 'unpaid'

    await query('UPDATE expenses SET status = $1, updated_at = NOW() WHERE id = $2', [newStatus, id])

    return NextResponse.json({ success: true, new_status: newStatus, total_paid: paid })
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Internal server error' }, { status: 500 })
  }
}
