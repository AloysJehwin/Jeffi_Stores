import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { parseBody } from '@/lib/shared/validate'
import { supportGate } from '@controller/lib/owner-support/access'
import { auditSupport } from '@controller/lib/owner-support/audit'
import { createCanned, listCanned } from '@controller/lib/owner-support/store'
import { MAX_BODY } from '@controller/lib/owner-support/types'

export const dynamic = 'force-dynamic'

const CannedBody = z.object({ title: z.string().trim().min(1, 'Give it a title').max(120), body: z.string().trim().min(1, 'Write the reply').max(MAX_BODY) })

export async function GET(request: NextRequest) {
  const p = await supportGate(request, 'read')
  if (p instanceof NextResponse) return p
  return NextResponse.json({ replies: await listCanned() })
}

export async function POST(request: NextRequest) {
  const p = await supportGate(request, 'manage')
  if (p instanceof NextResponse) return p
  const parsed = parseBody(CannedBody, await request.json().catch(() => null))
  if (!parsed.ok) return parsed.response
  const reply = await createCanned(parsed.data.title, parsed.data.body, p.controllerUserId)
  await auditSupport(p, { action: 'create', entityType: 'owner_support_canned_reply', entityId: reply.id, summary: `Canned reply added: ${reply.title}` }, request)
  return NextResponse.json({ reply }, { status: 201 })
}
