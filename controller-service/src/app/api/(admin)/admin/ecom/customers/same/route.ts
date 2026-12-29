import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { controllerHostRefusal } from '@/lib/controller-auth/gate'
import { hasScope } from '@/lib/auth/scopes'
import { sameCustomers } from '@controller/lib/customers/same'
import { recentMerges } from '@controller/lib/customers/merge'

export const dynamic = 'force-dynamic'

// "Same customer?": customers sharing a mailbox, phone or tax number, and the latest merges (with their way back).
export async function GET(request: NextRequest) {
  const refused = await controllerHostRefusal(request)
  if (refused) return refused
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'ecom_customers:read')) return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  const [same, merges] = await Promise.all([sameCustomers(), recentMerges()])
  return NextResponse.json({ ...same, merges })
}
