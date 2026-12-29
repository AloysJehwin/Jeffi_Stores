import { NextRequest, NextResponse } from 'next/server'
import { controllerApi } from '@/lib/i18n/api-text'
import { readUpload } from '@/lib/shared/form-file'
import { presignObjectGet } from '@/lib/shared/s3'
import { ownerApi } from '@controller/lib/ecom/owner-api'
import { handleOwnerChat } from '@controller/lib/owner-support/inbound'
import { fileDisposition, storeIncidentFile } from '@controller/lib/owner-support/incidents/files'
import { ownerFile, ownerFileCount, ownerIncidents, ownerReported } from '@controller/lib/owner-support/incidents/owner-store'
import { isUuid } from '@controller/lib/owner-support/incidents/schemas'
import { addEvent } from '@controller/lib/owner-support/incidents/store'
import { MAX_OWNER_FILES, type OwnerIncidentsResponse } from '@controller/lib/owner-support/incidents/types'

export const dynamic = 'force-dynamic'

const missing = async () => NextResponse.json({ error: await controllerApi('incidents.notFound') }, { status: 404 })

/**
 * The owner adds a file to their report (?incident=<id>, multipart: file): a screenshot, a video, a voice note. It lands
 * on the incident's timeline, and its name in their Help chat.
 */
export async function POST(request: NextRequest) {
  const g = await ownerApi(request)
  if (g instanceof NextResponse) return g
  const id = request.nextUrl.searchParams.get('incident')
  // Checked before the body is read: only their own open report takes files.
  const mine = isUuid(id) ? await ownerReported(g.owner.id, id) : null
  if (!id || !mine) return missing()
  if (mine.status === 'closed') return NextResponse.json({ error: await controllerApi('incidents.closed'), code: 'closed' }, { status: 409 })
  if ((await ownerFileCount(g.owner.id, id)) >= MAX_OWNER_FILES) return NextResponse.json({ error: await controllerApi('incidents.tooManyFiles') }, { status: 429 })
  const up = await readUpload(request, 'owner incident file')
  if ('error' in up) return NextResponse.json({ error: await controllerApi('noFileProvided') }, { status: 400 })
  const stored = await storeIncidentFile(id, up, 'owner')
  if (!stored.ok) return NextResponse.json({ error: await controllerApi(stored.error) }, { status: stored.status })
  const { file } = stored
  await addEvent(id, { kind: 'owner_note', file, actor: { id: null, name: g.owner.name || g.owner.email }, ownerId: g.owner.id })
  await handleOwnerChat({ id: g.owner.id, email: g.owner.email, name: g.owner.name }, mine.tenantId ?? g.tenant.id, `#${mine.number}`, [{ name: file.name, mime: file.mime, size: file.size }])
  return NextResponse.json({ incidents: await ownerIncidents(g.owner.id) } satisfies OwnerIncidentsResponse, { status: 201 })
}

/** Opens one of the owner's own files (?incident=&event=) through a short-lived link. */
export async function GET(request: NextRequest) {
  const g = await ownerApi(request)
  if (g instanceof NextResponse) return g
  const sp = request.nextUrl.searchParams
  const id = sp.get('incident')
  const event = sp.get('event')
  const f = isUuid(id) && isUuid(event) ? await ownerFile(g.owner.id, id, event) : null
  if (!f) return missing()
  return NextResponse.redirect(await presignObjectGet(f.key, 15 * 60, { disposition: fileDisposition(f) }), 302)
}
