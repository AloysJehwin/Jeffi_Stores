import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { handleBankProofList } from '@/lib/payments/bank-transfer/handlers'

export const dynamic = 'force-dynamic'

// Bank transfer proofs for Payment confirmations and the order page: ?status=pending&orderId=&limit=&offset=
export async function GET(request: NextRequest) {
  const admin = await requireAdminScope(request, 'financial:read')
  if (admin instanceof NextResponse) return admin
  return handleBankProofList(request)
}
