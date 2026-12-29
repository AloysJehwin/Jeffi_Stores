import { NextRequest, NextResponse } from 'next/server'
import { controllerApi } from '@/lib/i18n/api-text'
import { readUpload } from '@/lib/shared/form-file'
import { presignObjectGet } from '@/lib/shared/s3'
import { supportGate } from '@controller/lib/owner-support/access'
import { auditSupport } from '@controller/lib/owner-support/audit'
import { fileDisposition, storeIncidentFile } from '@controller/lib/owner-support/incidents/files'
import { isUuid } from '@controller/lib/owner-support/incidents/schemas'
import { addEvent, fileKey, getIncident, incidentDetail } from '@controller/lib/owner-support/incidents/store'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

const missing = async () => NextResponse.json({ error: await controllerApi('incidents.notFound') }, { status: 404 })

/** A file on the timeline (multipart: file, caption?): a screenshot, a screen recording, a voice note, a log. Internal, like notes. */
export async function POST(request: NextRequest, { params }: Ctx) {
  const p = await supportGate(request, 'manage')
  if (p instanceof NextResponse) return p
  const { id } = await params
  const incident = isUuid(id) ? await getIncident(id) : null
  if (!incident) return missing()
  const up = await readUpload(request, 'support incident file')
  if ('error' in up) return NextResponse.json({ error: await controllerApi('noFileProvided') }, { status: 400 })
  const stored = await storeIncidentFile(id, up, 'team')
  if (!stored.ok) return NextResponse.json({ error: await controllerApi(stored.error) }, { status: stored.status })
  const { file } = stored
  const caption = (up.field('caption') ?? '').trim().slice(0, 500) || null
  const event = await addEvent(id, { kind: 'file', body: caption, file, actor: { id: p.controllerUserId, name: p.name } })
  await auditSupport(
    p,
    { action: 'upload', entityType: 'support_incident', entityId: id, summary: `Incident #${incident.number}: file ${file.name}`, metadata: { eventId: event.id, mime: file.mime, size: file.size } },
    request
  )
  return NextResponse.json(await incidentDetail(id), { status: 201 })
}

/** Opens a file of the timeline (?event=<id>), the team's or an owner's, through a short-lived link. */
export async function GET(request: NextRequest, { params }: Ctx) {
  const p = await supportGate(request, 'read')
  if (p instanceof NextResponse) return p
  const { id } = await params
  const eventId = request.nextUrl.searchParams.get('event')
  const f = isUuid(id) && isUuid(eventId) ? await fileKey(id, eventId) : null
  if (!f) return missing()
  return NextResponse.redirect(await presignObjectGet(f.key, 15 * 60, { disposition: fileDisposition(f) }), 302)
}
