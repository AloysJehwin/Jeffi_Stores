import { NextResponse } from 'next/server'
import { enrollTotpAtSignIn } from '@/lib/auth/admin-login'

// Confirms the authenticator app set up during sign-in: {ticket, secret, code} → the session and recovery codes.
export async function POST(request: Request) {
  try {
    return await enrollTotpAtSignIn(request, await request.json().catch(() => ({})))
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
