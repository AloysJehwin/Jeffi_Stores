import { NextRequest, NextResponse } from 'next/server'
import { parseBody } from '@/lib/shared/validate'
import { controllerApi } from '@/lib/i18n/api-text'
import { supportGate } from '@controller/lib/owner-support/access'
import { auditSupport } from '@controller/lib/owner-support/audit'
import { planNotice, publicTarget, sendNotice } from '@controller/lib/owner-support/incidents/notify'
import { isUuid, NotifyBody } from '@controller/lib/owner-support/incidents/schemas'
import { getIncident, incidentDetail } from '@controller/lib/owner-support/incidents/store'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

const missing = async () => NextResponse.json({ error: await controllerApi('incidents.notFound') }, { status: 404 })

/** Who the fix notice would reach, on which channel, and who gets the approved template because WhatsApp's 24 hours are over. */
export async function GET(request: NextRequest, { params }: Ctx) {
  const p = await supportGate(request, 'read')
  if (p instanceof NextResponse) return p
  const { id } = await params
  const incident = isUuid(id) ? await getIncident(id) : null
  if (!incident) return missing()
  return NextResponse.json({ targets: (await planNotice(id)).map(publicTarget) })
}

/** Tells every reporter not yet told (all again with `again`) that it is fixed. Only on a member's click, only once fixed (closed after the fix too). */
export async function POST(request: NextRequest, { params }: Ctx) {
  const p = await supportGate(request, 'reply')
  if (p instanceof NextResponse) return p
  const { id } = await params
  const incident = isUuid(id) ? await getIncident(id) : null
  if (!incident) return missing()
  const fixed = incident.status === 'fixed' || (incident.status === 'closed' && !!incident.fixedAt)
  if (!fixed) return NextResponse.json({ error: await controllerApi('incidents.notFixed') }, { status: 409 })
  const parsed = parseBody(NotifyBody, await request.json().catch(() => null))
  if (!parsed.ok) return parsed.response
  const r = await sendNotice(id, parsed.data.body, { id: p.controllerUserId, name: p.name }, !!parsed.data.again)
  await auditSupport(
    p,
    {
      action: 'send',
      entityType: 'support_incident',
      entityId: id,
      summary: `Incident #${incident.number} fix notice: ${r.sent} sent, ${r.failed} failed, ${r.refused} not reachable`,
      metadata: { ...r, again: !!parsed.data.again },
    },
    request
  )
  return NextResponse.json({ ...r, detail: await incidentDetail(id) })
}
