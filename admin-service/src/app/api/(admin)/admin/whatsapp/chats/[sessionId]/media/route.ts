import { NextRequest, NextResponse } from 'next/server'
import { adminChat } from '@/lib/support/http'
import { chatMedia } from '@/lib/whatsapp/api'

export const dynamic = 'force-dynamic'

// The info pane's Media / Docs / Links: ?kind=media|docs|links&before=<ISO>&limit=.
export async function GET(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  const ctx = await adminChat(request, sessionId, 'whatsapp:read', { passive: true })
  if (ctx instanceof NextResponse) return ctx
  return chatMedia(request, ctx)
}
