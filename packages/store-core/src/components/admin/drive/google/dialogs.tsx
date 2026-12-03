'use client'

import { Dialog } from '@/components/admin/kit'
import type { WorkspaceFeature, WorkspaceStatus } from '@/lib/google-workspace/types'
import { connectGoogle } from './api'

export const FEATURES: { id: WorkspaceFeature; key: 'sheets' | 'drive' | 'docs'; name: string; what: string }[] = [
  { id: 'base', key: 'sheets', name: 'Google Sheets export', what: 'Export lists to Google Sheets and refresh them. Touches only the files this app creates.' },
  { id: 'drive', key: 'drive', name: 'Google Drive', what: 'Browse and search your Drive and shared drives, import files here, save files there, and sync folders you link.' },
  { id: 'docs', key: 'docs', name: 'Google Docs', what: 'Edit product descriptions, page text and quotation notes in Google Docs and bring the text back.' },
]

const btn = 'control-md border border-border-default text-foreground-secondary hover:bg-surface-secondary'
const primary = 'control-md bg-accent-500 font-semibold text-white hover:bg-accent-600 disabled:opacity-50'

/** Ask for one feature's permission before using it. */
export function ConnectDialog({ feature, status, newTab, onClose }: { feature: WorkspaceFeature; status: WorkspaceStatus; newTab?: boolean; onClose: () => void }) {
  const f = FEATURES.find(x => x.id === feature)!
  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      zIndex="z-[1100]"
      title={status.connected ? `Allow ${f.name}` : 'Connect Google Workspace'}
      footer={
        <>
          <button type="button" onClick={onClose} className={btn}>
            Cancel
          </button>
          {status.configured && status.canManage && (
            <button
              type="button"
              onClick={() => {
                connectGoogle(feature, newTab)
                if (newTab) onClose()
              }}
              className={primary}
            >
              Continue to Google
            </button>
          )}
        </>
      }
    >
      <div className="space-y-2 text-sm text-foreground-secondary">
        {!status.configured ? (
          <p>Google sign-in is not set up on this platform yet.</p>
        ) : !status.canManage ? (
          <p>Ask an admin who can edit the Drive to turn this on.</p>
        ) : (
          <>
            <p>{f.what}</p>
            <p>Google asks you to allow it. Nothing moves between Google and this store until you click something.</p>
            {newTab && <p>The sign-in opens in a new tab, so this page stays as it is.</p>}
          </>
        )}
      </div>
    </Dialog>
  )
}

export interface Report {
  title: string
  summary: string
  skipped: { name: string; reason: string }[]
}

/** What a transfer did, when something was left out. */
export function ReportDialog({ report, onClose }: { report: Report; onClose: () => void }) {
  return (
    <Dialog
      open
      onClose={onClose}
      size="md"
      zIndex="z-[1100]"
      title={report.title}
      description={report.summary}
      footer={
        <button type="button" onClick={onClose} className={primary}>
          Done
        </button>
      }
    >
      <ul className="max-h-72 divide-y divide-border-default overflow-y-auto rounded-lg border border-border-default text-sm">
        {report.skipped.map((s, i) => (
          <li key={i} className="flex flex-col gap-0.5 px-3 py-2 sm:flex-row sm:justify-between sm:gap-3">
            <span className="min-w-0 break-all text-foreground">{s.name}</span>
            <span className="text-foreground-muted sm:text-right">{s.reason}</span>
          </li>
        ))}
      </ul>
    </Dialog>
  )
}
