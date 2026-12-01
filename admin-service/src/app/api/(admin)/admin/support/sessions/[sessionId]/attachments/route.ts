import { NextRequest, NextResponse } from 'next/server'
import { adminChat } from '@/lib/support/http'
import { uploadChatAttachment } from '@/lib/support/inbox/api/upload'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// An agent's upload for a reply, kept in the chat's Drive folder.
export async function POST(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  const ctx = await adminChat(request, sessionId, 'customers:write')
  if (ctx instanceof NextResponse) return ctx
  return uploadChatAttachment(request, ctx)
}
