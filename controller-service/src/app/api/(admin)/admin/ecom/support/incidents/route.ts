import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { parseBody } from '@/lib/shared/validate'
import { controllerApi } from '@/lib/i18n/api-text'
import { supportGate } from '@controller/lib/owner-support/access'
import { auditSupport } from '@controller/lib/owner-support/audit'
import { getPerson } from '@controller/lib/owner-support/inbox'
import { CreateBody } from '@controller/lib/owner-support/incidents/schemas'
import { addEvent, addReport, createIncident, incidentDetail, listIncidents, memberExists } from '@controller/lib/owner-support/incidents/store'
import { reportFor } from '@controller/lib/owner-support/incidents/suggest'
import { INCIDENT_AREAS, INCIDENT_SEVERITIES, INCIDENT_STATUSES } from '@controller/lib/owner-support/incidents/types'

export const dynamic = 'force-dynamic'

const Status = z.enum([...INCIDENT_STATUSES, 'open', 'all']).catch('open')

/** The Incidents tab: ?status= (a state, open or all), severity, area, q, cursor; with the counts and the cards. */
export async function GET(request: NextRequest) {
  const p = await supportGate(request, 'read')
  if (p instanceof NextResponse) return p
  const sp = request.nextUrl.searchParams
  const severity = z.enum(INCIDENT_SEVERITIES).safeParse(sp.get('severity'))
  const area = z.enum(INCIDENT_AREAS).safeParse(sp.get('area'))
  return NextResponse.json(
    await listIncidents({
      status: Status.parse(sp.get('status') ?? 'open'),
      severity: severity.success ? severity.data : null,
      area: area.success ? area.data : null,
      q: sp.get('q')?.slice(0, 200) ?? null,
      cursor: sp.get('cursor'),
    })
  )
}

/** A new incident with the conversations that reported it: from a conversation, or a suggestion's group. */
export async function POST(request: NextRequest) {
  const p = await supportGate(request, 'manage')
  if (p instanceof NextResponse) return p
  const parsed = parseBody(CreateBody, await request.json().catch(() => null))
  if (!parsed.ok) return parsed.response
  const b = parsed.data
  if (b.ownerId && !(await memberExists(b.ownerId))) return NextResponse.json({ error: await controllerApi('memberNotFound') }, { status: 400 })
  const actor = { id: p.controllerUserId, name: p.name }
  const incident = await createIncident({ title: b.title, area: b.area, detail: b.detail, severity: b.severity, ownerId: b.ownerId ?? null }, actor)
  let reports = 0
  for (const ref of b.reports) {
    const person = await getPerson(ref.conversationId)
    const input = person ? await reportFor(person, ref.excerpt, ref.media ?? true) : null
    const added = input ? await addReport(incident.id, input, actor) : null
    if (!added) continue
    reports++
    await addEvent(incident.id, { kind: 'report', body: added.name, to: added.channel, actor })
  }
  await auditSupport(
    p,
    {
      action: 'create',
      entityType: 'support_incident',
      entityId: incident.id,
      summary: `Incident #${incident.number} opened: ${incident.title}`,
      metadata: { severity: incident.severity, area: incident.area, reports },
    },
    request
  )
  return NextResponse.json(await incidentDetail(incident.id), { status: 201 })
}
