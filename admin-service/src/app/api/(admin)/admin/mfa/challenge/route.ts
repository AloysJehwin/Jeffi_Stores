import { NextRequest, NextResponse } from 'next/server'
import { sendSecondFactor } from '@/lib/auth/admin-login'

export const dynamic = 'force-dynamic'

// Sends the sign-in code for a text/WhatsApp or email second factor: {ticket, method}.
export async function POST(request: NextRequest) {
  try {
    return await sendSecondFactor(request, await request.json().catch(() => ({})), 'admin')
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
