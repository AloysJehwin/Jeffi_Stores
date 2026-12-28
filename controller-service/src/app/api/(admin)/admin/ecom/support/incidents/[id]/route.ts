import { NextRequest, NextResponse } from 'next/server'
import { parseBody } from '@/lib/shared/validate'
import { controllerApi } from '@/lib/i18n/api-text'
import { supportGate } from '@controller/lib/owner-support/access'
import { auditSupport } from '@controller/lib/owner-support/audit'
import { isUuid, PatchBody } from '@controller/lib/owner-support/incidents/schemas'
import { incidentDetail, memberExists, updateIncident } from '@controller/lib/owner-support/incidents/store'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

const missing = async () => NextResponse.json({ error: await controllerApi('incidents.notFound') }, { status: 404 })

/** One incident with its reports and timeline. */
export async function GET(request: NextRequest, { params }: Ctx) {
  const p = await supportGate(request, 'read')
  if (p instanceof NextResponse) return p
  const { id } = await params
  const detail = isUuid(id) ? await incidentDetail(id) : null
  return detail ? NextResponse.json(detail) : missing()
}

/** Title, area, detail, severity, state or who works on it; every change lands on the timeline and in the audit log. */
export async function PATCH(request: NextRequest, { params }: Ctx) {
  const p = await supportGate(request, 'manage')
  if (p instanceof NextResponse) return p
  const { id } = await params
  if (!isUuid(id)) return missing()
  const parsed = parseBody(PatchBody, await request.json().catch(() => null))
  if (!parsed.ok) return parsed.response
  if (parsed.data.ownerId && !(await memberExists(parsed.data.ownerId))) return NextResponse.json({ error: await controllerApi('memberNotFound') }, { status: 400 })
  const patch = { ...parsed.data, ...(parsed.data.detail !== undefined ? { detail: parsed.data.detail || null } : {}) }
  const r = await updateIncident(id, patch, { id: p.controllerUserId, name: p.name })
  if (!r) return missing()
  if (Object.keys(r.diff).length) {
    await auditSupport(
      p,
      { action: 'update', entityType: 'support_incident', entityId: id, summary: `Incident #${r.incident.number}: ${Object.keys(r.diff).join(', ')}`, diff: r.diff },
      request
    )
  }
  return NextResponse.json(await incidentDetail(id))
}
