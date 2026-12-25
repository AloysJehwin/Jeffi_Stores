'use client'

import { useId, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { Ban } from 'lucide-react'
import { formatDate } from '@jeffi/i18n'
import { Dialog } from '@/components/admin/kit/dialog'
import { FormButton, FormField, TextInput } from '@/components/admin/kit/form'
import { StatusBadge, type StatusMap } from '@/components/admin/kit/status'

export interface MemberCert {
  id: string
  label: string | null
  serial_number: string
  issued_at: string | null
  expires_at: string
  is_revoked: boolean
  revoked_at?: string | null
  downloaded_at: string | null
}

type CertState = 'active' | 'pending' | 'revoked' | 'expired'

/** An owner's certificate counts as active without a portal download, as in the team list. */
export function certState(c: MemberCert, owner: boolean, now = Date.now()): CertState {
  if (c.is_revoked) return 'revoked'
  if (new Date(c.expires_at).getTime() < now) return 'expired'
  return c.downloaded_at || owner ? 'active' : 'pending'
}

/** A member's certificates, one per device: each revoked on its own, and another issued for a new device. */
export default function AdminCertificatesDialog({
  open,
  onClose,
  adminId,
  name,
  owner,
  active,
  certificates,
}: {
  open: boolean
  onClose: () => void
  adminId: string
  name: string
  owner: boolean
  active: boolean
  certificates: MemberCert[] | null | undefined
}) {
  const t = useTranslations('admin.core')
  const tc = useTranslations('common')
  const locale = useLocale()
  const timeZone = useStoreConfig().region?.timeZone
  const router = useRouter()
  const inputId = useId()
  const [label, setLabel] = useState('')
  const [issuing, setIssuing] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [confirmId, setConfirmId] = useState<string | null>(null)
  const [revoking, setRevoking] = useState<string | null>(null)

  const certs = certificates || []
  const day = (d: string) => formatDate(d, locale, { day: 'numeric', month: 'short', year: 'numeric' }, timeZone)
  const states: StatusMap = {
    active: { label: t('team.certStatus.active'), tone: 'green' },
    pending: { label: t('team.certStatus.pendingDownload'), tone: 'amber' },
    revoked: { label: t('team.certStatus.revoked'), tone: 'red' },
    expired: { label: t('team.certStatus.expired'), tone: 'red' },
  }

  async function issue(e: React.FormEvent) {
    e.preventDefault()
    setIssuing(true)
    setError(null)
    setNotice(null)
    try {
      const res = await fetch(`/api/admin/users/${adminId}/certificates`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ label }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data.error || tc('status.failed'))
        return
      }
      const values = { label: data.certificate?.label ?? label.trim(), url: data.portalUrl ?? '' }
      setNotice(data.emailSent ? t('team.certs.issued', values) : t('team.certs.issuedNoMail', values))
      setLabel('')
      router.refresh()
    } finally {
      setIssuing(false)
    }
  }

  async function revoke(id: string) {
    setConfirmId(null)
    setRevoking(id)
    setError(null)
    setNotice(null)
    try {
      const res = await fetch(`/api/admin/users/${adminId}/certificates/${id}`, { method: 'DELETE' })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        setError(data.error || tc('status.failed'))
        return
      }
      router.refresh()
    } finally {
      setRevoking(null)
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title={t('team.certs.title')} description={name} size="lg">
      <div className="space-y-5 max-md:space-y-4">
        <p className="text-xs text-foreground-muted">{t('team.certs.intro')}</p>

        {certs.length === 0 ? (
          <p className="text-sm text-foreground-muted">{t('team.certs.none')}</p>
        ) : (
          <ul className="divide-y divide-border-default rounded-lg border border-border-default">
            {certs.map(c => {
              const state = certState(c, owner)
              const live = state === 'active' || state === 'pending'
              return (
                <li key={c.id} className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2 px-4 py-3">
                  <div className="min-w-0">
                    <p className={`truncate text-sm font-medium ${live ? 'text-foreground' : 'text-foreground-muted'}`}>{c.label || t('team.certs.unnamed')}</p>
                    <p className="mt-0.5 text-xs text-foreground-muted">
                      {c.issued_at ? t('team.certs.issuedOn', { date: day(c.issued_at) }) : null}
                      {' · '}
                      {c.is_revoked && c.revoked_at
                        ? t('team.certs.revokedOn', { date: day(c.revoked_at) })
                        : c.downloaded_at
                          ? t('team.certs.downloadedOn', { date: day(c.downloaded_at) })
                          : t('team.certs.notDownloaded')}
                      {' · '}
                      {t('team.certs.expiresOn', { date: day(c.expires_at) })}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <StatusBadge status={state} map={states} />
                    {live &&
                      (confirmId === c.id ? (
                        <span className="flex items-center gap-1.5">
                          <span className="text-xs text-foreground-secondary">{t('team.certs.revokeAsk')}</span>
                          <button type="button" onClick={() => revoke(c.id)} className="max-md:min-h-11 max-md:min-w-11 text-xs font-medium text-red-600 hover:text-red-700">
                            {t('team.actions.yes')}
                          </button>
                          <button type="button" onClick={() => setConfirmId(null)} className="max-md:min-h-11 max-md:min-w-11 text-xs text-foreground-muted hover:text-foreground">
                            {t('team.actions.no')}
                          </button>
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmId(c.id)}
                          disabled={revoking === c.id}
                          title={t('team.certs.revoke')}
                          aria-label={t('team.certs.revokeNamed', { label: c.label || t('team.certs.unnamed') })}
                          className="p-1.5 max-md:p-3.5 rounded-lg text-foreground-secondary hover:text-red-500 hover:bg-surface-secondary transition-colors disabled:opacity-50"
                        >
                          <Ban className="w-4 h-4" aria-hidden />
                        </button>
                      ))}
                  </div>
                </li>
              )
            })}
          </ul>
        )}

        {error && <p className="text-xs text-red-600 dark:text-red-400 [overflow-wrap:anywhere]">{error}</p>}
        {notice && <p className="text-xs text-green-700 dark:text-green-400 [overflow-wrap:anywhere]">{notice}</p>}

        {active ? (
          <form onSubmit={issue} className="space-y-3 border-t border-border-default pt-4">
            <p className="text-sm font-semibold text-foreground">{t('team.certs.issueTitle')}</p>
            <FormField label={t('team.certs.device')} htmlFor={inputId} hint={t('team.certs.deviceHint')}>
              <TextInput id={inputId} value={label} onChange={e => setLabel(e.target.value)} maxLength={40} placeholder={t('team.certs.devicePlaceholder')} autoComplete="off" />
            </FormField>
            <div className="flex justify-end">
              <FormButton pending={issuing} pendingLabel={t('team.certs.issuing')} disabled={!label.trim()}>
                {t('team.certs.issue')}
              </FormButton>
            </div>
          </form>
        ) : (
          <p className="border-t border-border-default pt-4 text-xs text-foreground-muted">{t('team.certs.inactive')}</p>
        )}
      </div>
    </Dialog>
  )
}
