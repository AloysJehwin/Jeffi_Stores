import { NextRequest, NextResponse } from 'next/server'
import { failure, marketingGuard } from '@controller/lib/ecom-campaigns/api'
import { dryRun } from '@controller/lib/ecom-campaigns/engine'

export const dynamic = 'force-dynamic'

// GET → what the first step would do now (reach per channel, skips, problems, a rendered preview); nothing is written or sent.
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const me = await marketingGuard(req, 'read')
  if (me instanceof NextResponse) return me
  try {
    return NextResponse.json({ dryRun: await dryRun((await params).id) })
  } catch (e) {
    return failure(e, 'dry run')
  }
}
