import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { withPlan } from '@/lib/channels/route'
import { ajioReportsImport } from '@/lib/marketplace/ajio-import-route'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

/** An AJIO order, shipment or return report: preview with a column mapping, `commit=1` imports. */
export async function POST(request: NextRequest) {
  const admin = await withPlan(await requireAdminScope(request, 'ajio:write'), 'ajio:write', 'AJIO')
  if (admin instanceof NextResponse) return admin
  return ajioReportsImport(request, admin)
}
