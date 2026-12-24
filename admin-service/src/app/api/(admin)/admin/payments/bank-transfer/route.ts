import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { orOrderStaff } from '@/lib/payments/bank-transfer/access'
import { handleBankProofList } from '@/lib/payments/bank-transfer/handlers'

export const dynamic = 'force-dynamic'

// Bank transfer proofs for Payment confirmations and the order page: ?status=pending&orderId=&limit=&offset=
export async function GET(request: NextRequest) {
  let admin = await requireAdminScope(request, 'financial:read')
  // One order's payment may be its order staff's to confirm (access.ts); the store-wide list stays with Finance.
  if (request.nextUrl.searchParams.get('orderId')) admin = await orOrderStaff(request, 'read', admin)
  if (admin instanceof NextResponse) return admin
  return handleBankProofList(request)
}
