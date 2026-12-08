import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { driveActor } from '@/lib/drive/http'
import { finishConnect } from '@/lib/google-workspace/oauth'
import { auditWorkspace, workspaceFailure } from '@/lib/google-workspace/http'

export const dynamic = 'force-dynamic'

// Complete a sign-in with the ticket the callback put in the page's fragment.
export async function POST(request: NextRequest) {
  const actor = await driveActor(request, 'drive:write')
  if (actor instanceof NextResponse) return actor
  const body = (await request.json().catch(() => null)) as { ticket?: unknown } | null
  const ticket = typeof body?.ticket === 'string' ? body.ticket : ''
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(ticket)) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.invalidRequest') }, { status: 400 })
  }
  try {
    const { email } = await finishConnect(actor.adminId, ticket, actor.review)
    await auditWorkspace(request, actor.adminId, 'update', 'Connected Google Workspace')
    return NextResponse.json({ ok: true, email })
  } catch (err) {
    return workspaceFailure(err, 'Google sign-in')
  }
}
