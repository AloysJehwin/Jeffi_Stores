import { NextRequest, NextResponse } from 'next/server'
import { verifyCronRequest } from '@/lib/shared/cron-auth'
import { runDue } from '@controller/lib/ecom-campaigns/engine'
import { dueSyncs, syncDataset } from '@controller/lib/ecom-campaigns/datasets'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 120

// Platform job: ecom's own campaigns send their due steps (quiet hours and rates in lib/ecom-campaigns/engine.ts),
// then the Google Sheet and platform datasets due a sync refresh. One step failing does not stop the other.
export async function GET(req: NextRequest) {
  if (!verifyCronRequest(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const errors: string[] = []
  const campaigns = await runDue().catch(e => {
    errors.push(e?.message || 'Campaign run failed')
    return []
  })
  const synced: { id: string; error?: string | null }[] = []
  try {
    for (const id of await dueSyncs()) {
      const s = await syncDataset(id).catch(e => ({ error: e?.message || 'sync failed' }))
      synced.push({ id, error: s.error ?? null })
    }
  } catch (e: any) {
    errors.push(e?.message || 'Dataset sync failed')
  }
  const body = { campaigns, synced, ...(errors.length ? { error: errors[0] } : {}) }
  return NextResponse.json(body, { status: errors.length ? 500 : 200 })
}
