import { NextRequest, NextResponse } from 'next/server'
import { query } from '@/lib/shared/db'
import { adminFor, adminLanguage } from '@/lib/support/http'
import { getSessionRow } from '@/lib/support/sessions'
import { isSupportLanguage } from '@/lib/support/types'

export const dynamic = 'force-dynamic'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// The agent's chat language: customer messages are shown in it, replies are written in it.
export async function GET(request: NextRequest) {
  const admin = await adminFor(request, 'customers:read', { passive: true })
  if (admin instanceof NextResponse) return admin
  return NextResponse.json({ lang: await adminLanguage(admin.adminId) })
}

export async function PATCH(request: NextRequest) {
  const admin = await adminFor(request, 'customers:read')
  if (admin instanceof NextResponse) return admin
  const { lang, autoTranslate, noteClosed } = await request.json().catch(() => ({}))
  // The assistant's handover note this member closed in a chat, until the next handover.
  if (noteClosed !== undefined) {
    const sessionId = noteClosed?.sessionId
    const at = noteClosed?.handoffAt
    if (typeof sessionId !== 'string' || !UUID.test(sessionId) || typeof at !== 'string' || Number.isNaN(Date.parse(at))) return NextResponse.json({ error: 'Invalid note' }, { status: 400 })
    if (!(await getSessionRow(sessionId).catch(() => null))) return NextResponse.json({ error: 'Session not found' }, { status: 404 })
    const handoffAt = new Date(at).toISOString()
    await query(
      `INSERT INTO support_note_closes (admin_id, session_id, handoff_at) VALUES ($1, $2, $3)
       ON CONFLICT (admin_id, session_id) DO UPDATE SET handoff_at = EXCLUDED.handoff_at, closed_at = now()`,
      [admin.adminId, sessionId, handoffAt]
    )
    return NextResponse.json({ noteClosed: { sessionId, handoffAt } })
  }
  // The WhatsApp inbox's own switch, per member.
  if (typeof autoTranslate === 'boolean') {
    await query(`UPDATE admins SET inbox_auto_translate = $2 WHERE id = $1`, [admin.adminId, autoTranslate])
    return NextResponse.json({ autoTranslate })
  }
  if (!isSupportLanguage(lang)) return NextResponse.json({ error: 'Unsupported language' }, { status: 400 })
  await query(`UPDATE admins SET support_language = $2 WHERE id = $1`, [admin.adminId, lang])
  return NextResponse.json({ lang })
}
