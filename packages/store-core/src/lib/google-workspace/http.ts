import 'server-only'
import { NextRequest, NextResponse } from 'next/server'
import { DriveError } from '@/lib/drive/files'
import { logAdminAudit, type AuditAction } from '@/lib/shared/admin-audit'
import { WorkspaceError } from './errors'

export function workspaceFailure(err: unknown, what: string): NextResponse {
  if (err instanceof WorkspaceError) return NextResponse.json({ error: err.message, code: err.code, feature: err.feature }, { status: err.status })
  if (err instanceof DriveError) return NextResponse.json({ error: err.message }, { status: err.status })
  // Name only: an error message could carry a file name or text.
  console.error(`[google-workspace] ${what} failed`, (err as Error)?.name)
  return NextResponse.json({ error: `${what} failed` }, { status: 500 })
}

export function auditWorkspace(request: NextRequest, adminId: string, action: AuditAction, summary: string, metadata?: Record<string, unknown>) {
  return logAdminAudit({ adminId, action, entityType: 'google_workspace', summary, metadata, request }).catch(() => {})
}
