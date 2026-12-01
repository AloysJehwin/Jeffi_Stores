import { NextRequest, NextResponse } from 'next/server'
import { adminChat } from '@/lib/support/http'
import { chatGet, chatPatch } from '@/lib/whatsapp/api'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  const ctx = await adminChat(request, sessionId, 'whatsapp:read', { passive: true })
  if (ctx instanceof NextResponse) return ctx
  return chatGet(ctx)
}

// Pin, archive, label, switch the AI or close/reopen the chat.
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  const ctx = await adminChat(request, sessionId, 'whatsapp:write')
  if (ctx instanceof NextResponse) return ctx
  return chatPatch(request, ctx)
}
