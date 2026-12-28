import { NextRequest, NextResponse } from 'next/server'
import { parseBody } from '@/lib/shared/validate'
import { controllerApi } from '@/lib/i18n/api-text'
import { supportGate } from '@controller/lib/owner-support/access'
import { auditSupport } from '@controller/lib/owner-support/audit'
import { getPerson } from '@controller/lib/owner-support/inbox'
import { isUuid, ReportRef } from '@controller/lib/owner-support/incidents/schemas'
import { addEvent, addReport, getIncident, incidentDetail, removeReport } from '@controller/lib/owner-support/incidents/store'
import { reportFor } from '@controller/lib/owner-support/incidents/suggest'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

const missing = async (key = 'incidents.notFound') => NextResponse.json({ error: await controllerApi(key) }, { status: 404 })

/**
 * Adds a conversation's report: what the person last wrote (unless the member wrote the words themselves) and the files
 * they sent lately (unless media is false). Once per conversation.
 */
export async function POST(request: NextRequest, { params }: Ctx) {
  const p = await supportGate(request, 'manage')
  if (p instanceof NextResponse) return p
  const { id } = await params
  const incident = isUuid(id) ? await getIncident(id) : null
  if (!incident) return missing()
  const parsed = parseBody(ReportRef, await request.json().catch(() => null))
  if (!parsed.ok) return parsed.response
  const person = await getPerson(parsed.data.conversationId)
  const input = person ? await reportFor(person, parsed.data.excerpt, parsed.data.media ?? true) : null
  if (!input) return missing('conversationNotFound')
  const actor = { id: p.controllerUserId, name: p.name }
  const added = await addReport(id, input, actor)
  if (!added) return NextResponse.json({ added: false, ...(await incidentDetail(id)) })
  await addEvent(id, { kind: 'report', body: added.name, to: added.channel, actor })
  await auditSupport(
    p,
    {
      action: 'update',
      entityType: 'support_incident',
      entityId: id,
      summary: `Incident #${incident.number}: report added`,
      metadata: { reportId: added.id, source: added.source, conversationId: added.conversationId, channel: added.channel, media: added.media.length },
    },
    request
  )
  return NextResponse.json({ added: true, ...(await incidentDetail(id)) }, { status: 201 })
}

/** Takes a report off (?report=<id>): it was about something else. */
export async function DELETE(request: NextRequest, { params }: Ctx) {
  const p = await supportGate(request, 'manage')
  if (p instanceof NextResponse) return p
  const { id } = await params
  const reportId = request.nextUrl.searchParams.get('report')
  const incident = isUuid(id) ? await getIncident(id) : null
  if (!incident || !isUuid(reportId)) return missing()
  const removed = await removeReport(id, reportId)
  if (!removed) return missing()
  await addEvent(id, { kind: 'unreport', body: removed.name, to: removed.channel, actor: { id: p.controllerUserId, name: p.name } })
  await auditSupport(
    p,
    { action: 'update', entityType: 'support_incident', entityId: id, summary: `Incident #${incident.number}: report removed`, metadata: { reportId, conversationId: removed.conversationId } },
    request
  )
  return NextResponse.json(await incidentDetail(id))
}
