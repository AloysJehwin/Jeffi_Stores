'use client'

import { useEffect, useState } from 'react'
import { Download, ExternalLink, FilePlus2, FileText, Loader2, Pencil } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { fieldInputCls, useActionToast } from '@/components/admin/kit'
import { useConfirm } from '@/contexts/ConfirmContext'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import type { DocLink } from '@/lib/google-workspace/doc-types'
import type { WorkspaceStatus } from '@/lib/google-workspace/types'
import { gcall, GOOGLE_BASE, send, useWorkspaceStatus } from '@/components/admin/drive/google/api'
import { ConnectDialog } from '@/components/admin/drive/google/dialogs'

const btn = 'control-sm inline-flex items-center gap-1.5 border border-border-default text-foreground-secondary hover:bg-surface-secondary disabled:opacity-50'

type Props = {
  /** null while the record is unsaved: the doc is then remembered only on this page. */
  linkKey: string | null
  title: string
  value: string
  onChange: (text: string) => void
  disabled?: boolean
  importable?: boolean
}

/** "Edit in Google Docs" for a long-text field: open a doc with the text, pull it back, or import one. */
export default function GoogleDocsActions(props: Props) {
  const canWrite = useCanWrite('drive')
  const status = useWorkspaceStatus(canWrite && !props.disabled)
  if (!canWrite || props.disabled || !status?.configured) return null
  return <DocsButtons {...props} status={status} />
}

function DocsButtons({ linkKey, title, value, onChange, importable, status }: Props & { status: WorkspaceStatus }) {
  const t = useTranslations('admin.marketing')
  const toast = useActionToast()
  const confirm = useConfirm()
  const [doc, setDoc] = useState<DocLink | null>(null)
  const [busy, setBusy] = useState<'edit' | 'pull' | 'import' | null>(null)
  const [gate, setGate] = useState(false)
  const [importing, setImporting] = useState(false)
  const [address, setAddress] = useState('')
  const ready = status.features.docs

  useEffect(() => {
    if (!linkKey || !ready) return
    let live = true
    gcall<{ doc: DocLink | null }>(`${GOOGLE_BASE}/docs?key=${encodeURIComponent(linkKey)}`).then(
      d => live && setDoc(d.doc),
      () => {}
    )
    return () => {
      live = false
    }
  }, [linkKey, ready])

  const need = (then: () => void) => (ready ? then() : setGate(true))
  const post = <T,>(body: Record<string, unknown>) => gcall<T>(`${GOOGLE_BASE}/docs`, send('POST', { key: linkKey, ...body }))

  const edit = async (fresh: boolean) => {
    // Opened during the click so the browser does not treat it as a pop-up.
    const tab = window.open('', '_blank')
    if (tab) tab.opener = null
    setBusy('edit')
    try {
      const out = await post<DocLink & { existed: boolean }>({ action: 'edit', title, text: value, fresh })
      setDoc(out)
      if (tab) tab.location.href = out.url
      toast.success(t(out.existed ? 'googleDocs.opened' : 'googleDocs.created'))
    } catch (e: any) {
      tab?.close()
      toast.error(e.message)
    } finally {
      setBusy(null)
    }
  }

  const bring = async (kind: 'pull' | 'import') => {
    setBusy(kind)
    try {
      const out = await post<DocLink & { text: string }>(kind === 'pull' ? { action: 'pull', docId: doc?.docId } : { action: 'import', link: address })
      const replace =
        !value.trim() ||
        out.text === value ||
        (await confirm({
          title: t('googleDocs.replaceTitle'),
          message: t('googleDocs.replaceMessage', { title: out.title }),
          confirmLabel: t('googleDocs.replace'),
        }))
      if (!replace) return
      onChange(out.text)
      setDoc(out)
      setImporting(false)
      setAddress('')
      toast.success(t('googleDocs.broughtIn'))
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setBusy(null)
    }
  }

  const spin = <Loader2 className="h-3.5 w-3.5 animate-spin" />

  return (
    <div className="mt-1.5 space-y-1.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <button type="button" className={btn} disabled={!!busy} onClick={() => need(() => edit(false))}>
          {busy === 'edit' ? spin : <Pencil className="h-3.5 w-3.5" />} {t('googleDocs.edit')}
        </button>
        {doc && (
          <>
            <button type="button" className={btn} disabled={!!busy} onClick={() => need(() => bring('pull'))}>
              {busy === 'pull' ? spin : <Download className="h-3.5 w-3.5" />} {t('googleDocs.pull')}
            </button>
            <a href={doc.url} target="_blank" rel="noopener noreferrer" className={btn}>
              <ExternalLink className="h-3.5 w-3.5" /> {t('googleDocs.openDoc')}
            </a>
            <button type="button" className={btn} disabled={!!busy} onClick={() => need(() => edit(true))}>
              <FilePlus2 className="h-3.5 w-3.5" /> {t('googleDocs.newDoc')}
            </button>
          </>
        )}
        {importable && (
          <button type="button" className={btn} aria-expanded={importing} onClick={() => need(() => setImporting(v => !v))}>
            <FileText className="h-3.5 w-3.5" /> {t('googleDocs.importDoc')}
          </button>
        )}
      </div>
      {importing && (
        <div className="flex flex-wrap gap-1.5">
          <input
            value={address}
            onChange={e => setAddress(e.target.value)}
            onKeyDown={e => {
              if (e.key !== 'Enter') return
              e.preventDefault()
              if (address.trim() && !busy) bring('import')
            }}
            aria-label={t('googleDocs.address')}
            placeholder={t('googleDocs.paste')}
            className={`${fieldInputCls} min-w-[12rem] flex-1`}
          />
          <button type="button" className={btn} disabled={!address.trim() || !!busy} onClick={() => bring('import')}>
            {busy === 'import' ? spin : null} {t('googleDocs.import')}
          </button>
        </div>
      )}
      {gate && <ConnectDialog feature="docs" status={status} newTab onClose={() => setGate(false)} />}
    </div>
  )
}
