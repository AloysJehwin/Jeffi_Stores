import { NextRequest, NextResponse } from 'next/server'
import { failure, marketingGuard, originRequest } from '@controller/lib/ecom-campaigns/api'
import { createDataset, listDatasets } from '@controller/lib/ecom-campaigns/datasets'
import { outreachLists, PLATFORM_LABELS } from '@controller/lib/ecom-campaigns/sources'
import { sheetConnection } from '@controller/lib/outreach/list-sync'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 60

// GET → { datasets, platform: { kinds, lists }, sheet: { connected, serviceAccountEmail } }.
// POST multipart { file, name, mapping, default_consent } or JSON { source: google_sheet | platform | manual, name, ... } → { dataset, sync, errors }.
export async function GET(req: NextRequest) {
  const me = await marketingGuard(req, 'read')
  if (me instanceof NextResponse) return me
  try {
    const [datasets, lists, sheet] = await Promise.all([
      listDatasets(),
      outreachLists().catch(() => []),
      sheetConnection().catch(() => ({ connected: false, kind: null, serviceAccountEmail: null, canCreate: false })),
    ])
    return NextResponse.json({ datasets, platform: { kinds: PLATFORM_LABELS, lists }, sheet })
  } catch (e) {
    return failure(e, 'list datasets')
  }
}

export async function POST(req: NextRequest) {
  const me = await marketingGuard(req, 'write')
  if (me instanceof NextResponse) return me
  try {
    const o = await originRequest(req)
    if (!o.name) return NextResponse.json({ error: 'Name the dataset' }, { status: 400 })
    const r = await createDataset({ name: o.name, origin: o.origin, mapping: o.mapping, defaultConsent: o.defaultConsent, actor: me.userId })
    return NextResponse.json({ ...r, errors: r.errors.slice(0, 50) }, { status: 201 })
  } catch (e) {
    return failure(e, 'create dataset')
  }
}
