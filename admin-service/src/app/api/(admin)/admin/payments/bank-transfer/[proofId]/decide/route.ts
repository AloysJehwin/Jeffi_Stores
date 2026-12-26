import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { orOrderStaff } from '@/lib/payments/bank-transfer/access'
import { handleBankProofDecide } from '@/lib/payments/bank-transfer/handlers'

export const dynamic = 'force-dynamic'

// Approve (marks the order paid) or reject (with a reason; the customer can send a new proof).
export async function POST(request: NextRequest, { params }: { params: Promise<{ proofId: string }> }) {
  const admin = await orOrderStaff(request, 'write', await requireAdminScope(request, 'financial:write'))
  if (admin instanceof NextResponse) return admin
  return handleBankProofDecide(request, (await params).proofId, admin)
}
