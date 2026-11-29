import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { parseBody } from '@/lib/shared/validate'
import { supportGate } from '@controller/lib/owner-support/access'
import { auditSupport } from '@controller/lib/owner-support/audit'
import { deleteCanned, updateCanned } from '@controller/lib/owner-support/store'
import { MAX_BODY } from '@controller/lib/owner-support/types'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }
const Patch = z
  .object({ title: z.string().trim().min(1).max(120).optional(), body: z.string().trim().min(1).max(MAX_BODY).optional() })
  .refine(b => b.title !== undefined || b.body !== undefined, 'Nothing to change')
const notFound = () => NextResponse.json({ error: 'Canned reply not found' }, { status: 404 })

export async function PATCH(request: NextRequest, { params }: Ctx) {
  const p = await supportGate(request, 'manage')
  if (p instanceof NextResponse) return p
  const { id } = await params
  const parsed = parseBody(Patch, await request.json().catch(() => null))
  if (!parsed.ok) return parsed.response
  if (!z.string().uuid().safeParse(id).success) return notFound()
  const reply = await updateCanned(id, parsed.data)
  if (!reply) return notFound()
  await auditSupport(p, { action: 'update', entityType: 'owner_support_canned_reply', entityId: id, summary: `Canned reply edited: ${reply.title}` }, request)
  return NextResponse.json({ reply })
}

export async function DELETE(request: NextRequest, { params }: Ctx) {
  const p = await supportGate(request, 'manage')
  if (p instanceof NextResponse) return p
  const { id } = await params
  if (!z.string().uuid().safeParse(id).success || !(await deleteCanned(id))) return notFound()
  await auditSupport(p, { action: 'delete', entityType: 'owner_support_canned_reply', entityId: id, summary: 'Canned reply deleted' }, request)
  return NextResponse.json({ ok: true })
}
