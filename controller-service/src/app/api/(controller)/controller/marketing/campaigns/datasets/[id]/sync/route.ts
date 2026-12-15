import { NextRequest, NextResponse } from 'next/server'
import { failure, marketingGuard, notFound, UUID } from '@controller/lib/ecom-campaigns/api'
import { syncDataset } from '@controller/lib/ecom-campaigns/datasets'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 60

// POST → { sync }: re-reads a Google Sheet or platform dataset now (an upload or a hand-made one re-applies its mapping).
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const me = await marketingGuard(req, 'write')
  if (me instanceof NextResponse) return me
  try {
    const { id } = await params
    if (!UUID.test(id)) return notFound()
    return NextResponse.json({ sync: await syncDataset(id) })
  } catch (e) {
    return failure(e, 'sync dataset')
  }
}
