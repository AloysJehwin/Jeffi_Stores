'use client'

import { useTranslations } from 'next-intl'
import { Dialog } from '@/components/admin/kit'
import type { WorkspaceFeature, WorkspaceStatus } from '@/lib/google-workspace/types'
import { connectGoogle } from './api'

export const FEATURES: { id: WorkspaceFeature; key: 'sheets' | 'drive' | 'docs'; name: string; what: string }[] = [
  { id: 'base', key: 'sheets', name: 'Google Sheets export', what: 'Export lists to Google Sheets and refresh them. Touches only the files this app creates.' },
  { id: 'drive', key: 'drive', name: 'Google Drive', what: 'Browse and search your Drive and shared drives, import files here, save files there, and sync folders you link.' },
  { id: 'docs', key: 'docs', name: 'Google Docs', what: 'Edit product descriptions, page text and quotation notes in Google Docs and bring the text back.' },
]

// Rendered by id from drive.google.features; the brand-only names stay as written here.
// i18n-keys: admin.kit.drive.google.features.*
const btn = 'control-md border border-border-default text-foreground-secondary hover:bg-surface-secondary'
const primary = 'control-md bg-accent-500 font-semibold text-white hover:bg-accent-600 disabled:opacity-50'

/** Ask for one feature's permission before using it. */
export function ConnectDialog({ feature, status, newTab, onClose }: { feature: WorkspaceFeature; status: WorkspaceStatus; newTab?: boolean; onClose: () => void }) {
  const t = useTranslations('admin.kit')
  const tc = useTranslations('common')
  const f = FEATURES.find(x => x.id === feature)!
  const name = f.id === 'base' ? t('drive.google.features.base.name') : f.name
  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      zIndex="z-[1100]"
      title={status.connected ? t('drive.google.allowFeature', { name }) : t('drive.google.connectWorkspace')}
      footer={
        <>
          <button type="button" onClick={onClose} className={btn}>
            {tc('actions.cancel')}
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
              {t('drive.google.continue')}
            </button>
          )}
        </>
      }
    >
      <div className="space-y-2 text-sm text-foreground-secondary">
        {!status.configured ? (
          <p>{t('drive.google.notSetUp')}</p>
        ) : !status.canManage ? (
          <p>{t('drive.google.askAdmin')}</p>
        ) : (
          <>
            <p>{t(`drive.google.features.${f.id}.what`)}</p>
            <p>{t('drive.google.asksYou')}</p>
            {newTab && <p>{t('drive.google.newTab')}</p>}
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
  const t = useTranslations('admin.kit')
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
          {t('drive.google.done')}
        </button>
      }
    >
      <ul className="max-h-72 divide-y divide-border-default overflow-y-auto rounded-lg border border-border-default text-sm">
        {report.skipped.map((s, i) => (
          <li key={i} className="flex flex-col gap-0.5 px-3 py-2 sm:flex-row sm:justify-between sm:gap-3">
            <span className="min-w-0 break-all text-foreground">{s.name}</span>
            <span className="text-foreground-muted sm:text-right [overflow-wrap:anywhere]">{s.reason}</span>
          </li>
        ))}
      </ul>
    </Dialog>
  )
}
