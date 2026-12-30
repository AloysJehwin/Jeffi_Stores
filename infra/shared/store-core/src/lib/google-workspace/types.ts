// Client-safe Google Workspace constants and shapes.

export const DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file'
export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive'
export const DOCS_SCOPE = 'https://www.googleapis.com/auth/documents'

/** base = files the app creates (Sheets export); drive = the owner's whole Drive; docs = Google Docs text. */
export type WorkspaceFeature = 'base' | 'drive' | 'docs'

// Incremental authorization: each feature asks only for its own scope, on top of what is granted.
// drive.file comes along so the account's email can be read.
export const FEATURE_SCOPES: Record<WorkspaceFeature, string[]> = {
  base: [DRIVE_FILE_SCOPE],
  drive: [DRIVE_FILE_SCOPE, DRIVE_SCOPE],
  docs: [DRIVE_FILE_SCOPE, DOCS_SCOPE],
}

export const isFeature = (v: unknown): v is WorkspaceFeature => v === 'base' || v === 'drive' || v === 'docs'

export function hasFeature(scopes: string[], feature: WorkspaceFeature): boolean {
  const granted = new Set(scopes)
  if (feature === 'drive') return granted.has(DRIVE_SCOPE)
  if (feature === 'docs') return granted.has(DOCS_SCOPE)
  return granted.has(DRIVE_FILE_SCOPE) || granted.has(DRIVE_SCOPE)
}

export type WorkspaceErrorCode = 'not_configured' | 'not_connected' | 'scope_missing' | 'reconnect' | 'not_found' | 'invalid' | 'google'

export interface WorkspaceStatus {
  configured: boolean
  connected: boolean
  email: string | null
  features: { sheets: boolean; drive: boolean; docs: boolean }
  canManage: boolean
}

export const GOOGLE_FOLDER_MIME = 'application/vnd.google-apps.folder'
export const GOOGLE_DOC_MIME = 'application/vnd.google-apps.document'
export const GOOGLE_SHEET_MIME = 'application/vnd.google-apps.spreadsheet'
export const GOOGLE_SLIDES_MIME = 'application/vnd.google-apps.presentation'
export const GOOGLE_SHORTCUT_MIME = 'application/vnd.google-apps.shortcut'

/** One row of the Google Drive browser. `driveId` is set inside shared drives. */
export interface GoogleItem {
  id: string
  name: string
  mimeType: string
  isFolder: boolean
  /** Docs, Sheets, Slides and friends: no bytes of their own, exported on import. */
  isNative: boolean
  size: number | null
  modifiedAt: string | null
  webViewLink: string | null
  driveId: string | null
}

export interface TransferResult {
  files: number
  folders: number
  skipped: { name: string; reason: string }[]
  /** More matched than one run handles. */
  more: boolean
}

export interface SyncLink {
  folderId: string
  googleFolderId: string
  googleFolderName: string
  webViewLink: string | null
  lastSyncedAt: string | null
  /** Set on a subfolder that sync paired: the folder the user linked. */
  syncedUnder: string | null
}

export interface SyncResult {
  pulled: number
  pushed: number
  linked: number
  skipped: { name: string; reason: string }[]
  more: boolean
}

export const GOOGLE_ID = /^[A-Za-z0-9_-]{5,200}$/
export const isGoogleId = (v: unknown): v is string => typeof v === 'string' && (v === 'root' || GOOGLE_ID.test(v))
