import { NextRequest, NextResponse } from 'next/server'
import { adminChat } from '@/lib/support/http'
import { chatSearch } from '@/lib/whatsapp/api'

export const dynamic = 'force-dynamic'

// Find messages inside this contact's thread: ?q= (2 to 100 characters).
export async function GET(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  const ctx = await adminChat(request, sessionId, 'whatsapp:read', { passive: true })
  if (ctx instanceof NextResponse) return ctx
  return chatSearch(request, ctx)
}
