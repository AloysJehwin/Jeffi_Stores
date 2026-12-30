import { NextRequest, NextResponse } from 'next/server'
import { verifyCronRequest } from '@/lib/shared/cron-auth'
import { runPoShipments } from '@/lib/purchasing/po-shipment-tracking'

export const dynamic = 'force-dynamic'

// Every 30 minutes: purchase order shipments past their expected day, and trackers for courier shipments.
export async function GET(request: NextRequest) {
  if (!verifyCronRequest(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try {
    return NextResponse.json({ ok: true, ...(await runPoShipments()) })
  } catch (err) {
    console.error('[po-shipments]', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json({ error: 'failed' }, { status: 500 })
  }
}
