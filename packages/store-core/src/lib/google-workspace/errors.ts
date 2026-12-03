import type { WorkspaceErrorCode, WorkspaceFeature } from './types'

// 409 for anything the user fixes by connecting: 401/403 would read as our own session failing.
const DEFAULTS: Record<WorkspaceErrorCode, { status: number; message: string }> = {
  not_configured: { status: 503, message: 'Google sign-in is not set up on this platform yet' },
  not_connected: { status: 409, message: 'Connect Google Workspace first' },
  scope_missing: { status: 409, message: 'Google has not granted this permission yet' },
  reconnect: { status: 409, message: 'The Google sign-in expired. Connect Google Workspace again.' },
  not_found: { status: 404, message: 'Not found in Google, or this account cannot open it' },
  invalid: { status: 400, message: 'Invalid request' },
  google: { status: 502, message: 'Google could not complete the request' },
}

export class WorkspaceError extends Error {
  readonly status: number
  constructor(
    readonly code: WorkspaceErrorCode,
    message?: string,
    readonly feature?: WorkspaceFeature,
    status?: number
  ) {
    super(message ?? DEFAULTS[code].message)
    this.status = status ?? DEFAULTS[code].status
  }
}
