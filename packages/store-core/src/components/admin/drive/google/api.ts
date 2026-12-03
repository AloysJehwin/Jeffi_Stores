'use client'

import { useCallback, useEffect, useState } from 'react'
import type { GoogleItem, SyncLink, SyncResult, TransferResult, WorkspaceFeature, WorkspaceStatus } from '@/lib/google-workspace/types'

// Browser side of the Google Workspace routes.

export const GOOGLE_BASE = '/api/admin/drive/google'

export class GoogleCallError extends Error {
  constructor(message: string, readonly code?: string, readonly feature?: WorkspaceFeature) {
    super(message)
  }
}

export async function gcall<T>(url: string, init: RequestInit = {}): Promise<T> {
  const json = typeof init.body === 'string'
  const res = await fetch(url, { credentials: 'include', ...init, headers: json ? { 'Content-Type': 'application/json', ...init.headers } : init.headers })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new GoogleCallError(data?.error || 'Something went wrong', data?.code, data?.feature)
  return data as T
}

export const send = (method: string, body?: unknown): RequestInit => ({ method, body: body === undefined ? undefined : JSON.stringify(body) })

export interface GoogleListing {
  items: GoogleItem[]
  nextPageToken: string | null
  sharedDrives: { id: string; name: string }[]
}

export const googleApi = {
  status: () => gcall<WorkspaceStatus>(GOOGLE_BASE),
  finish: (ticket: string) => gcall<{ ok: true; email: string | null }>(`${GOOGLE_BASE}/finish`, send('POST', { ticket })),
  disconnect: () => gcall<{ ok: true; revoked: boolean }>(`${GOOGLE_BASE}/disconnect`, send('POST')),
  files(p: { folder?: string; q?: string; drive?: string; pageToken?: string }, signal?: AbortSignal) {
    const sp = new URLSearchParams()
    for (const [k, v] of Object.entries(p)) if (v) sp.set(k, v)
    return gcall<GoogleListing>(`${GOOGLE_BASE}/files?${sp}`, { signal })
  },
  previewUrl: (id: string) => `${GOOGLE_BASE}/files/${encodeURIComponent(id)}/preview`,
  import: (ids: string[], folderId: string | null, format: 'office' | 'pdf') =>
    gcall<TransferResult & { folderId: string }>(`${GOOGLE_BASE}/import`, send('POST', { ids, folderId, format })),
  save: (fileIds: string[], folderIds: string[], googleFolderId: string) =>
    gcall<TransferResult & { webViewLink: string | null }>(`${GOOGLE_BASE}/save`, send('POST', { fileIds, folderIds, googleFolderId })),
  syncLink: (folderId: string) => gcall<{ link: SyncLink | null }>(`${GOOGLE_BASE}/sync/${folderId}`),
  link: (folderId: string, googleFolderId: string) => gcall<{ link: SyncLink }>(`${GOOGLE_BASE}/sync/${folderId}`, send('PUT', { googleFolderId })),
  sync: (folderId: string) => gcall<SyncResult>(`${GOOGLE_BASE}/sync/${folderId}`, send('POST')),
  unlink: (folderId: string) => gcall(`${GOOGLE_BASE}/sync/${folderId}`, send('DELETE')),
}

/** Start the Google sign-in for one feature. A new tab keeps an unsaved form where it is. */
export function connectGoogle(feature: WorkspaceFeature, newTab = false) {
  const url = `${GOOGLE_BASE}/connect?feature=${feature}`
  if (newTab) window.open(url, '_blank', 'noopener')
  else window.location.assign(url)
}

const CHANGED = 'google-workspace:changed'
export const workspaceChanged = () => window.dispatchEvent(new Event(CHANGED))

/** The store's connection; reloads when it changes and when the tab is focused again after a sign-in. */
export function useWorkspaceStatus(enabled = true): WorkspaceStatus | null {
  const [status, setStatus] = useState<WorkspaceStatus | null>(null)
  const load = useCallback(() => {
    if (!enabled) return
    googleApi.status().then(
      s => setStatus(s && s.features ? s : null),
      () => setStatus(null)
    )
  }, [enabled])
  useEffect(() => {
    load()
    window.addEventListener(CHANGED, load)
    window.addEventListener('focus', load)
    return () => {
      window.removeEventListener(CHANGED, load)
      window.removeEventListener('focus', load)
    }
  }, [load])
  return status
}
