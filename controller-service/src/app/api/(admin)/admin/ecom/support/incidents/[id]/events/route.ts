import { NextRequest, NextResponse } from 'next/server'
import { parseBody } from '@/lib/shared/validate'
import { controllerApi } from '@/lib/i18n/api-text'
import { supportGate } from '@controller/lib/owner-support/access'
import { auditSupport } from '@controller/lib/owner-support/audit'
import { isUuid, NoteBody } from '@controller/lib/owner-support/incidents/schemas'
import { addEvent, getIncident, incidentDetail } from '@controller/lib/owner-support/incidents/store'

export const dynamic = 'force-dynamic'

/** An internal note on the timeline: reporters never see it. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const p = await supportGate(request, 'manage')
  if (p instanceof NextResponse) return p
  const { id } = await params
  const incident = isUuid(id) ? await getIncident(id) : null
  if (!incident) return NextResponse.json({ error: await controllerApi('incidents.notFound') }, { status: 404 })
  const parsed = parseBody(NoteBody, await request.json().catch(() => null))
  if (!parsed.ok) return parsed.response
  const event = await addEvent(id, { kind: 'note', body: parsed.data.body, actor: { id: p.controllerUserId, name: p.name } })
  await auditSupport(p, { action: 'note', entityType: 'support_incident', entityId: id, summary: `Incident #${incident.number}: note`, metadata: { eventId: event.id } }, request)
  return NextResponse.json(await incidentDetail(id), { status: 201 })
}
