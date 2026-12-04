'use client'

import { useEffect, useState } from 'react'
import { ExternalLink, Loader2, RefreshCw, Sheet } from 'lucide-react'
import { connectGoogle, gcall, send, useWorkspaceStatus } from '@/components/admin/drive/google/api'
import { useActionToast } from '@/components/admin/kit/toast'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import type { ExportContext, ExportOptions } from '@/lib/export/types'
import type { SheetLink } from '@/lib/google-workspace/sheet-types'

const btn = 'control-sm inline-flex items-center gap-1.5 border border-border-default text-foreground-secondary hover:bg-surface-secondary disabled:opacity-50'

type Props = { exportKey: string; options: ExportOptions; context: ExportContext; disabled?: boolean }

/** The export dialog's "Google Sheets" choice: a new sheet, or the linked one rewritten with these choices. */
export default function SheetsExport(props: Props) {
  const canWrite = useCanWrite('drive')
  const status = useWorkspaceStatus(canWrite)
  if (!canWrite || !status?.configured) return null
  return <SheetsActions {...props} ready={status.features.sheets} />
}

function SheetsActions({ exportKey, options, context, disabled, ready }: Props & { ready: boolean }) {
  const toast = useActionToast()
  const [sheet, setSheet] = useState<SheetLink | null>(null)
  const [busy, setBusy] = useState<'new' | 'refresh' | null>(null)
  const url = `/api/admin/export/${encodeURIComponent(exportKey)}/google-sheets`

  useEffect(() => {
    let live = true
    gcall<{ sheet: SheetLink | null }>(url).then(
      // A sheet a write already set wins over a load that answers after it.
      d => live && setSheet(s => s ?? d.sheet ?? null),
      () => {}
    )
    return () => {
      live = false
    }
  }, [url])

  const write = async (mode: 'new' | 'refresh') => {
    // Opened during the click so the browser does not treat it as a pop-up.
    const tab = window.open('', '_blank')
    if (tab) {
      tab.opener = null
      tab.document.body.textContent = 'Preparing your Google Sheet…'
    }
    setBusy(mode)
    try {
      const out = await gcall<{ sheet: SheetLink }>(url, send('POST', { mode, options, context }))
      setSheet(out.sheet)
      if (tab) tab.location.href = out.sheet.url
      toast.success(`${mode === 'new' ? 'Created' : 'Refreshed'} the Google Sheet (${out.sheet.rowCount.toLocaleString('en-IN')} rows)`)
    } catch (e: any) {
      tab?.close()
      toast.error(e.message)
    } finally {
      setBusy(null)
    }
  }

  const spin = <Loader2 className="h-3.5 w-3.5 animate-spin" />

  return (
    <fieldset>
      <legend className="mb-2 text-xs font-medium uppercase tracking-wide text-foreground-muted">Google Sheets</legend>
      <div className="flex flex-wrap items-center gap-1.5">
        {ready ? (
          <>
            <button type="button" className={btn} disabled={disabled || !!busy} onClick={() => write('new')}>
              {busy === 'new' ? spin : <Sheet className="h-3.5 w-3.5" />} Export to Google Sheets
            </button>
            {sheet && (
              <>
                <button type="button" className={btn} disabled={disabled || !!busy} onClick={() => write('refresh')}>
                  {busy === 'refresh' ? spin : <RefreshCw className="h-3.5 w-3.5" />} Refresh sheet
                </button>
                <a href={sheet.url} target="_blank" rel="noopener noreferrer" className={btn}>
                  <ExternalLink className="h-3.5 w-3.5" /> Open sheet
                </a>
              </>
            )}
          </>
        ) : (
          <button type="button" className={btn} onClick={() => connectGoogle('base', true)}>
            <Sheet className="h-3.5 w-3.5" /> Connect Google to export to Sheets
          </button>
        )}
      </div>
      <p className="mt-1.5 text-[11px] text-foreground-muted">
        {!ready
          ? 'Google will ask to let this app create and manage only the files it makes.'
          : sheet
            ? `Refresh rewrites “${sheet.title}” with the rows and columns chosen here (last ${new Date(sheet.refreshedAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}).`
            : 'Creates a new sheet in your Google Drive with the rows and columns chosen here.'}
      </p>
    </fieldset>
  )
}
