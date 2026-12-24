'use client'

import { useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { FileUp } from 'lucide-react'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { Banner, Dialog, FileButton, FormButton, FormField, TextInput, useActionToast } from '@/components/admin/kit'
import AdminSelect from '@/components/admin/AdminSelect'
import type { SupportedBank } from '@/lib/finance/bank-statements/types'
import type { ImportResult, StatementPreview } from '@/lib/finance/bank-reconciliation/imports'
import type { BankAccountRow } from '@/lib/finance/bank-reconciliation/types'
import { accountName, errorKey } from './bank-ui'
import { UploadPreview } from './UploadPreview'

const MAX_BYTES = 10 * 1024 * 1024
const ACCEPT = '.pdf,.csv,.tsv,.txt,.xls,.xlsx,.xml,.sta,.mt940,.940,.ofx,.qfx'

type Failure = { code: string; candidates?: string[] }

/** Pick a statement, see what it holds, then import it. The file is parsed on the server and not kept. */
export function UploadDialog({ open, onClose, accounts, banks, onImported }: { open: boolean; onClose: () => void; accounts: BankAccountRow[]; banks: SupportedBank[]; onImported: () => void }) {
  const t = useTranslations('admin.commerce.financial.bank')
  const canWrite = useCanWrite('financial:write')
  const toast = useActionToast()
  const passwordRef = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [password, setPassword] = useState('')
  const [bankHint, setBankHint] = useState('')
  const [accountId, setAccountId] = useState('')
  const [nickname, setNickname] = useState('')
  const [preview, setPreview] = useState<StatementPreview | null>(null)
  const [failure, setFailure] = useState<Failure | null>(null)
  const [pending, setPending] = useState(false)
  const [dragging, setDragging] = useState(false)

  function reset() {
    setFile(null)
    setPassword('')
    setBankHint('')
    setAccountId('')
    setNickname('')
    setPreview(null)
    setFailure(null)
  }

  function close() {
    reset()
    onClose()
  }

  function pick(f: File | undefined) {
    setPreview(null)
    setFailure(null)
    if (!f) return setFile(null)
    if (f.size > MAX_BYTES) {
      setFile(null)
      return setFailure({ code: 'too_large' })
    }
    setFile(f)
  }

  async function send(mode: 'preview' | 'import') {
    if (!file) return setFailure({ code: 'file_required' })
    const fd = new FormData()
    fd.append('file', file)
    fd.append('mode', mode)
    if (password) fd.append('password', password)
    if (bankHint) fd.append('bankHint', bankHint)
    if (accountId) fd.append('accountId', accountId)
    if (mode === 'import' && nickname.trim()) fd.append('nickname', nickname.trim())
    setPending(true)
    setFailure(null)
    const res = await fetch('/api/admin/financial/bank/upload', { method: 'POST', body: fd, credentials: 'include', headers: { 'x-requested-with': 'fetch' } }).catch(() => null)
    const j = res ? await res.json().catch(() => ({})) : {}
    setPending(false)
    if (!res?.ok || !j.ok) {
      setPreview(null)
      setFailure({ code: j.error || 'generic', candidates: j.candidates })
      if (j.error === 'password_required' || j.error === 'wrong_password') setTimeout(() => passwordRef.current?.focus(), 0)
      return
    }
    if (mode === 'preview') return setPreview(j as StatementPreview)
    const done = j as ImportResult
    toast.success(done.imported ? t('upload.done', { imported: done.imported, linked: done.reconcile.autoMatched, suggested: done.reconcile.suggested }) : t('upload.nothingNew'))
    onImported()
    close()
  }

  if (!canWrite) return null
  const candidates = failure?.candidates?.length ? banks.filter(b => failure.candidates!.includes(b.code)) : []
  const bankOptions = [{ value: '', label: t('upload.bankAuto') }, ...(candidates.length ? candidates : banks).map(b => ({ value: b.code, label: b.name }))]
  const fresh = preview ? preview.lines - preview.duplicates : 0
  const needsPassword = failure?.code === 'password_required' || failure?.code === 'wrong_password'

  return (
    <Dialog
      open={open}
      onClose={close}
      size="lg"
      title={t('upload.title')}
      description={t('upload.description')}
      dismissible={!pending}
      footer={
        preview ? (
          <>
            <FormButton type="button" variant="secondary" onClick={() => setPreview(null)} disabled={pending}>
              {t('upload.back')}
            </FormButton>
            <FormButton type="button" pending={pending} pendingLabel={t('upload.importing')} disabled={!fresh || !!preview.alreadyImported} onClick={() => send('import')}>
              {t('upload.import', { count: fresh })}
            </FormButton>
          </>
        ) : (
          <>
            <FormButton type="button" variant="secondary" onClick={close} disabled={pending}>
              {t('upload.cancel')}
            </FormButton>
            <FormButton type="button" pending={pending} pendingLabel={t('upload.reading')} disabled={!file} onClick={() => send('preview')}>
              {t('upload.preview')}
            </FormButton>
          </>
        )
      }
    >
      {failure && (
        <div className="mb-4">
          {/* i18n-keys: admin.commerce.financial.bank.errors.* */}
          <Banner ok={false}>{t(errorKey(failure.code))}</Banner>
        </div>
      )}
      {preview ? (
        <div className="space-y-4">
          <UploadPreview p={preview} />
          {!preview.account && (
            <FormField label={t('upload.nickname')} hint={t('upload.nicknameHint')}>
              <TextInput value={nickname} onChange={e => setNickname(e.target.value)} maxLength={60} />
            </FormField>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <div
            onDragOver={e => {
              e.preventDefault()
              setDragging(true)
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={e => {
              e.preventDefault()
              setDragging(false)
              pick(e.dataTransfer.files?.[0])
            }}
            className={`flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 py-8 text-center ${dragging ? 'border-accent-500 bg-accent-50 dark:bg-accent-900/20' : 'border-border-default'}`}
          >
            <FileUp aria-hidden className="h-8 w-8 text-foreground-muted" />
            <p className="text-sm text-foreground">{file ? file.name : t('upload.drop')}</p>
            {file && <p className="text-xs text-foreground-muted">{t('upload.size', { size: (file.size / 1024 / 1024).toFixed(2) })}</p>}
            <FileButton aria-label={t('upload.choose')} label={file ? t('upload.replace') : t('upload.choose')} accept={ACCEPT} onFile={pick} />
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <FormField label={t('upload.password')} hint={t('upload.passwordHint')} error={needsPassword ? t(errorKey(failure!.code)) : undefined}>
              <TextInput ref={passwordRef} type="password" autoComplete="off" value={password} onChange={e => setPassword(e.target.value)} maxLength={128} />
            </FormField>
            <FormField label={t('upload.bank')} hint={t('upload.bankHint')}>
              <AdminSelect md value={bankHint} onChange={setBankHint} options={bankOptions} />
            </FormField>
            <FormField label={t('upload.account')} span={2}>
              <AdminSelect md value={accountId} onChange={setAccountId} options={[{ value: '', label: t('upload.accountAuto') }, ...accounts.filter(a => !a.archived).map(a => ({ value: a.id, label: accountName(a) }))]} />
            </FormField>
          </div>
        </div>
      )}
    </Dialog>
  )
}
