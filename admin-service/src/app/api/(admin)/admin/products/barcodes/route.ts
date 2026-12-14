import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { withPlan } from '@/lib/channels/route'
import { coverage } from '@/lib/gtin-sync/coverage'
import { barcodeFail, readBody, UUID } from '@/lib/gtin-sync/http'
import { pauseResume, startRun } from '@/lib/gtin-sync/runs'

export const dynamic = 'force-dynamic'

// Catalogue barcodes: coverage per brand, the latest run, undecided prefixes; start, pause and resume the sync run.
// Literal scopes (the scope audit reads them): reads products:read, writes products:write.

/** Coverage per brand, the latest run and the prefixes waiting for a decision. */
export async function GET(request: NextRequest) {
  const admin = await withPlan(await requireAdminScope(request, 'products:read'), 'products:read', 'Barcodes')
  if (admin instanceof NextResponse) return admin
  try {
    return NextResponse.json(await coverage())
  } catch (e) {
    return barcodeFail(e)
  }
}

/** Starts a run ({ mode: 'dry_run' | 'apply', brandId? }); 409 while another is queued or running. */
export async function POST(request: NextRequest) {
  const admin = await withPlan(await requireAdminScope(request, 'products:write'), 'products:write', 'Barcodes')
  if (admin instanceof NextResponse) return admin
  const b = await readBody(request)
  if (b.mode !== 'dry_run' && b.mode !== 'apply') return NextResponse.json({ error: 'mode must be dry_run or apply' }, { status: 400 })
  if (b.brandId != null && (typeof b.brandId !== 'string' || !UUID.test(b.brandId))) return NextResponse.json({ error: 'brandId is not valid' }, { status: 400 })
  try {
    return NextResponse.json({ run: await startRun({ mode: b.mode, brandId: b.brandId ?? null, by: admin.email ?? null }) }, { status: 201 })
  } catch (e) {
    return barcodeFail(e)
  }
}

/** { runId, action: 'pause' | 'resume' }. */
export async function PATCH(request: NextRequest) {
  const admin = await withPlan(await requireAdminScope(request, 'products:write'), 'products:write', 'Barcodes')
  if (admin instanceof NextResponse) return admin
  const b = await readBody(request)
  if (typeof b.runId !== 'string' || !UUID.test(b.runId)) return NextResponse.json({ error: 'runId is not valid' }, { status: 400 })
  if (b.action !== 'pause' && b.action !== 'resume') return NextResponse.json({ error: 'action must be pause or resume' }, { status: 400 })
  try {
    return NextResponse.json({ run: await pauseResume(b.runId, b.action) })
  } catch (e) {
    return barcodeFail(e)
  }
}
