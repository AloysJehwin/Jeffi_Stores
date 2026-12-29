import 'server-only'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { parseBody } from '@/lib/shared/validate'
import { agentRef, type Admin } from '@/lib/support/http'
import { inboxErrorResponse } from '@/lib/support/inbox/errors'
import type { ChatCtx } from '@/lib/support/inbox/api/ctx'
import { getSessionDto } from '@/lib/support/sessions'
import { setContactBlocked } from './block'
import { createQuickReply, deleteQuickReply, listQuickReplies, quickReplyCreateSchema, quickReplyUpdateSchema, updateQuickReply } from './quick-replies'
import { shareSchema, shareToChat } from './share'
import { sendTyping } from './typing'

// Post-gate bodies of the WhatsApp page's typing, block, share and quick-reply routes.

function failure(tag: string, message: string, err: unknown) {
  const known = inboxErrorResponse(err)
  if (known) return known
  console.error(`[whatsapp] ${tag}`, err)
  return NextResponse.json({ error: message }, { status: 500 })
}

export async function typing({ session }: ChatCtx) {
  return NextResponse.json({ ok: true, sent: await sendTyping(session) })
}

export async function block(request: NextRequest, { admin, session }: ChatCtx) {
  const parsed = parseBody(z.object({ blocked: z.boolean() }), await request.json().catch(() => null))
  if (!parsed.ok) return parsed.response
  try {
    await setContactBlocked(session, parsed.data.blocked, admin.adminId)
    return NextResponse.json({ chat: await getSessionDto(session.id) })
  } catch (err) {
    return failure('block POST', 'Could not update the block', err)
  }
}

export async function share(request: NextRequest, { admin, session }: ChatCtx) {
  const parsed = parseBody(shareSchema, await request.json().catch(() => null))
  if (!parsed.ok) return parsed.response
  try {
    return NextResponse.json({ message: await shareToChat(session, parsed.data, await agentRef(admin)) })
  } catch (err) {
    return failure('share POST', 'Could not send it', err)
  }
}

export async function quickRepliesList() {
  try {
    return NextResponse.json({ replies: await listQuickReplies() })
  } catch (err) {
    return failure('quick-replies GET', 'Could not load the quick replies', err)
  }
}

export async function quickReplyCreate(request: NextRequest, admin: Admin) {
  const parsed = parseBody(quickReplyCreateSchema, await request.json().catch(() => null))
  if (!parsed.ok) return parsed.response
  try {
    return NextResponse.json({ reply: await createQuickReply(parsed.data, admin.adminId) })
  } catch (err) {
    return failure('quick-replies POST', 'Could not save the quick reply', err)
  }
}

const idSchema = z.string().uuid()

export async function quickReplyUpdate(request: NextRequest, id: string) {
  if (!idSchema.safeParse(id).success) return NextResponse.json({ error: 'Quick reply not found' }, { status: 404 })
  const parsed = parseBody(quickReplyUpdateSchema, await request.json().catch(() => null))
  if (!parsed.ok) return parsed.response
  try {
    return NextResponse.json({ reply: await updateQuickReply(id, parsed.data) })
  } catch (err) {
    return failure('quick-replies PATCH', 'Could not save the quick reply', err)
  }
}

export async function quickReplyDelete(id: string) {
  if (!idSchema.safeParse(id).success) return NextResponse.json({ error: 'Quick reply not found' }, { status: 404 })
  try {
    await deleteQuickReply(id)
    return NextResponse.json({ ok: true })
  } catch (err) {
    return failure('quick-replies DELETE', 'Could not delete the quick reply', err)
  }
}
