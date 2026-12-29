import 'server-only'
import { NextResponse } from 'next/server'
import { hasScope } from '@/lib/auth/scopes'

/** A failure the inbox routes report to the agent as { error, code? }. */
export class InboxError extends Error {
  constructor(message: string, public status = 400, public code?: string) {
    super(message)
    this.name = 'InboxError'
  }
}

export const windowClosed = () => new InboxError('The 24-hour window is closed. Send a template first, or wait for the customer to reply.', 409, 'window_closed')

/** The JSON response for an InboxError; anything else is rethrown after logging by the caller. */
export function inboxErrorResponse(e: unknown): NextResponse | null {
  if (!(e instanceof InboxError)) return null
  return NextResponse.json({ error: e.message, ...(e.code ? { code: e.code } : {}) }, { status: e.status })
}

/** 403 unless the admin also holds the record's own scope (orders:read, quotations:write...). */
export function needScope(admin: { role: string; scopes?: string[] | null }, scope: string): NextResponse | null {
  return hasScope(admin.role, admin.scopes ?? [], scope) ? null : NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
}
