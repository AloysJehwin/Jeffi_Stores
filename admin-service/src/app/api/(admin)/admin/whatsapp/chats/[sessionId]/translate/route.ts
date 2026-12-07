import { NextRequest, NextResponse } from 'next/server'
import { adminChat } from '@/lib/support/http'
import { translateMessages } from '@/lib/whatsapp/api'

export const dynamic = 'force-dynamic'

// Translate several messages of the chat into the reader's language at once (reading, so read access is enough).
export async function POST(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  const ctx = await adminChat(request, sessionId, 'whatsapp:read')
  if (ctx instanceof NextResponse) return ctx
  return translateMessages(request, ctx)
}
