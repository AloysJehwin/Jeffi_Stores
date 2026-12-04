import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { withPlan } from '@/lib/channels/route'
import { listingTasksGet, listingsSubmit } from '@/lib/marketplace/catalog-routes'
import { myntraSheetSubmit } from '@/lib/marketplace/myntra-sheet'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

export async function GET(request: NextRequest) {
  const admin = await withPlan(await requireAdminScope(request, 'myntra:read'), 'myntra:read', 'Myntra')
  if (admin instanceof NextResponse) return admin
  return listingTasksGet('myntra')
}

/** Submits picked units (JSON keys) or a filled catalogue sheet (form file) to Myntra; the sync cron polls the result. */
export async function POST(request: NextRequest) {
  const admin = await withPlan(await requireAdminScope(request, 'myntra:write'), 'myntra:write', 'Myntra')
  if (admin instanceof NextResponse) return admin
  if (request.headers.get('content-type')?.startsWith('multipart/form-data')) return myntraSheetSubmit(request, admin)
  return listingsSubmit(request, 'myntra', admin)
}
