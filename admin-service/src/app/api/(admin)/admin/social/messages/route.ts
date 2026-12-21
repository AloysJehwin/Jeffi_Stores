import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { readJson } from '@/lib/channels/route'
import { DmError, loadDmOlder, loadDmThread, loadDmThreads, sendDm } from '@/lib/social/instagram-dm'
import { readHistoryQuery } from '@/lib/shared/chat-history'
import { socialOwner } from '@/lib/social/owner'

export const dynamic = 'force-dynamic'

// Instagram Direct conversations, read live from Meta (nothing stored). The flagship's tenant id is null.
const THREAD_ID = /^[A-Za-z0-9_:.-]{3,200}$/

const fail = async (e: unknown) => {
  const status = e instanceof DmError ? e.status : 502
  if (e instanceof Error) return NextResponse.json({ error: e.message }, { status })
  const t = await getTranslations('admin.core')
  return NextResponse.json({ error: t('api.social.requestFailed') }, { status })
}

export async function GET(request: NextRequest) {
  const admin = await requireAdminScope(request, 'social:read')
  if (admin instanceof NextResponse) return admin
  const tenantId = await socialOwner(admin)
  const thread = request.nextUrl.searchParams.get('thread')
  try {
    if (thread) {
      if (!THREAD_ID.test(thread)) {
        const t = await getTranslations('admin.core')
        return NextResponse.json({ error: t('api.social.unknownConversation') }, { status: 400 })
      }
      // ?before=<Meta's cursor> is the page above (chat-history contract); without it, the conversation and its newest page.
      const h = readHistoryQuery(request.nextUrl.searchParams, { cursor: 'opaque' })
      if (h === 'bad') {
        const t = await getTranslations('admin.core')
        return NextResponse.json({ error: t('api.social.requestFailed') }, { status: 400 })
      }
      if (h?.before) return NextResponse.json(await loadDmOlder(tenantId, thread, h.before, h.limit))
      return NextResponse.json({ thread: await loadDmThread(tenantId, thread) })
    }
    return NextResponse.json(await loadDmThreads(tenantId))
  } catch (e) {
    return fail(e)
  }
}

export async function POST(request: NextRequest) {
  const admin = await requireAdminScope(request, 'social:write')
  if (admin instanceof NextResponse) return admin
  const body = await readJson(request)
  const threadId = typeof body?.threadId === 'string' ? body.threadId : ''
  const text = typeof body?.text === 'string' ? body.text.trim() : ''
  if (!THREAD_ID.test(threadId)) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.social.unknownConversation') }, { status: 400 })
  }
  if (!text) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.social.writeMessage') }, { status: 400 })
  }
  try {
    return NextResponse.json({ ok: true, ...(await sendDm(await socialOwner(admin), threadId, text)) })
  } catch (e) {
    return fail(e)
  }
}
