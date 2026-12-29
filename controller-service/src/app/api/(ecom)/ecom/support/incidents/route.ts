import { NextRequest, NextResponse } from 'next/server'
import { parseBody } from '@/lib/shared/validate'
import { controllerApi } from '@/lib/i18n/api-text'
import { ownerApi } from '@controller/lib/ecom/owner-api'
import { handleOwnerChat } from '@controller/lib/owner-support/inbound'
import { OwnerAddBody } from '@controller/lib/owner-support/incidents/schemas'
import { ownerIncidents, ownerReported } from '@controller/lib/owner-support/incidents/owner-store'
import { addEvent } from '@controller/lib/owner-support/incidents/store'
import type { OwnerIncidentsResponse } from '@controller/lib/owner-support/incidents/types'

export const dynamic = 'force-dynamic'

// The signed-in owner's reported problems: the incidents their conversations were added to, with the state. Never the
// team's notes, files or who works on it; only their own reports and what they added (files: ./files).

export async function GET(request: NextRequest) {
  const g = await ownerApi(request)
  if (g instanceof NextResponse) return g
  return NextResponse.json({ incidents: await ownerIncidents(g.owner.id) } satisfies OwnerIncidentsResponse)
}

/** The owner adds to their report: it lands on the incident's timeline and in their Help chat, where the team answers. */
export async function POST(request: NextRequest) {
  const g = await ownerApi(request)
  if (g instanceof NextResponse) return g
  const parsed = parseBody(OwnerAddBody, await request.json().catch(() => null))
  if (!parsed.ok) return parsed.response
  const mine = await ownerReported(g.owner.id, parsed.data.incidentId)
  if (!mine) return NextResponse.json({ error: await controllerApi('incidents.notFound') }, { status: 404 })
  if (mine.status === 'closed') return NextResponse.json({ error: await controllerApi('incidents.closed'), code: 'closed' }, { status: 409 })
  await addEvent(parsed.data.incidentId, { kind: 'owner_note', body: parsed.data.text, actor: { id: null, name: g.owner.name || g.owner.email }, ownerId: g.owner.id })
  // The Help chat of the store the report was for; the open store only when it names none.
  await handleOwnerChat({ id: g.owner.id, email: g.owner.email, name: g.owner.name }, mine.tenantId ?? g.tenant.id, `#${mine.number}: ${parsed.data.text}`)
  return NextResponse.json({ incidents: await ownerIncidents(g.owner.id) } satisfies OwnerIncidentsResponse, { status: 201 })
}
