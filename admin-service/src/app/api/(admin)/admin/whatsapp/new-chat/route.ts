import { NextRequest, NextResponse } from 'next/server'
import { adminFor } from '@/lib/support/http'
import { startChat } from '@/lib/support/inbox/api/dispatch'

export const dynamic = 'force-dynamic'

// Start a WhatsApp conversation with a number: its open chat (or a new one) gets an approved template.
export async function POST(request: NextRequest) {
  const admin = await adminFor(request, 'whatsapp:write')
  if (admin instanceof NextResponse) return admin
  return startChat(request, { admin }, 'inbox')
}
