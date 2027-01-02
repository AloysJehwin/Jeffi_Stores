import { NextRequest, NextResponse } from 'next/server'
import { adminFor, agentRef } from '@/lib/support/http'
import { inboxErrorResponse, needScope } from '@/lib/support/inbox/errors'
import { parseBody } from '@/lib/shared/validate'
import { phoneChatSchema } from '@/lib/support/text/phone-chat'
import { recordChatInfo, textRecord } from '@/lib/support/text/record-chat'
import { TEXT_KINDS, TEXT_SCOPE, type TextKind } from '@/lib/support/text/types'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ kind: string; id: string }> }

// "Text on WhatsApp" on a record: the admin's own WhatsApp number, the person's open Support chat and its 24 h window.

/** The record's kind and id, checked against the admin's right to read such records. */
async function record(admin: Parameters<typeof needScope>[0], { params }: Ctx) {
  const { kind, id } = await params
  if (!(TEXT_KINDS as readonly string[]).includes(kind)) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return needScope(admin, TEXT_SCOPE[kind as TextKind]) ?? { kind: kind as TextKind, id }
}

function failed(err: unknown, error: string) {
  const known = inboxErrorResponse(err)
  if (known) return known
  console.error('[support] text', err)
  return NextResponse.json({ error }, { status: 500 })
}

export async function GET(request: NextRequest, ctx: Ctx) {
  const admin = await adminFor(request, 'customers:read')
  if (admin instanceof NextResponse) return admin
  const g = await record(admin, ctx)
  if (g instanceof NextResponse) return g
  try {
    return NextResponse.json(await recordChatInfo(g.kind, g.id))
  } catch (err) {
    return failed(err, 'Could not load the chat')
  }
}

// The edited message in an open window, else one of the record's approved templates.
export async function POST(request: NextRequest, ctx: Ctx) {
  const admin = await adminFor(request, 'customers:write')
  if (admin instanceof NextResponse) return admin
  const g = await record(admin, ctx)
  if (g instanceof NextResponse) return g
  const parsed = parseBody(phoneChatSchema, await request.json().catch(() => ({})))
  if (!parsed.ok) return parsed.response
  try {
    return NextResponse.json(await textRecord(await agentRef(admin), g.kind, g.id, parsed.data))
  } catch (err) {
    return failed(err, 'Could not send on WhatsApp')
  }
}
