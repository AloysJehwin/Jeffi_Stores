import { NextRequest, NextResponse } from 'next/server'
import { requireController } from '@/lib/controller-auth/gate'
import { sseStream } from '@/lib/shared/sse'
import { resolveTenant } from '@/lib/tenancy/tenant-context'
import { subscribeLiveChanges } from '@/lib/live/feed'
import { CONTROL_PLANE_LIVE } from '@/lib/live/pool'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// Live refresh for controller pages: a `hello` with the server's release, then `{ kind: 'live', tables, own }` frames,
// own = the control plane or the controller's own store. Other stores' writes reach only the pages a route rule names
// (lib/live/routes-controller.ts).
export async function GET(request: NextRequest) {
  const me = await requireController(request, null)
  if (me instanceof NextResponse) return me
  const mine = (await resolveTenant().catch(() => null))?.tenantId ?? null
  return sseStream(request, async send => {
    send({ kind: 'hello', release: process.env.NEXT_PUBLIC_GIT_SHA })
    return subscribeLiveChanges('all', frame => send({ kind: 'live', tables: frame.tables, at: frame.at, own: frame.tenantId === mine || frame.tenantId === CONTROL_PLANE_LIVE }))
  })
}
