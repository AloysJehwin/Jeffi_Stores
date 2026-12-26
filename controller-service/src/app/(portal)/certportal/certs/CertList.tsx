'use client'

import { useEffect, useState, useCallback } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { TIME_ZONE, formatDate } from '@jeffi/i18n'
import CertsLoading from './CertsLoading'

interface Cert {
  serial: string
  commonName: string
  /** The device it was issued for (Laptop, Phone), when the admin issued one per device. */
  label?: string | null
  role: string | null
  storeName: string | null
  /** The admin panel the certificate opens, e.g. admin-<slug>.jeffistores.in or admin.<store domain>. */
  adminHost: string | null
  /** A controller-member certificate: opens the controller, no mobile step. */
  isController?: boolean
  expiresAt: string
  downloadedAt: string | null
  /** The store's clock; none for Jeffi's own certificates, which read on Indian time. */
  timeZone?: string | null
  status: 'available' | 'downloaded' | 'revoked' | 'expired'
  needsMobile?: boolean
  mobileHint?: string | null
}

const STATUS_STYLE: Record<string, string> = {
  available: 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300',
  downloaded: 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300',
  revoked: 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300',
  expired: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-300',
}
// i18n-keys: controller.console.certportal.status.*

export default function CertList() {
  const t = useTranslations('controller.console')
  const roleName = (role: string) => {
    const key = `certportal.certs.roles.${role.replace(/_(\w)/g, (_, c: string) => c.toUpperCase())}`
    return t.has(key) ? t(key) : role.replace(/_/g, ' ')
  }
  const locale = useLocale()
  const day = (v: string, zone?: string | null) => formatDate(v, locale, { day: 'numeric', month: 'short', year: 'numeric' }, zone || TIME_ZONE)
  const [certs, setCerts] = useState<Cert[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [password, setPassword] = useState<{ serial: string; value: string } | null>(null)

  const load = useCallback(() => {
    fetch('/api/certportal/certs', { credentials: 'include' })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(t('certportal.certs.signInAgain')))))
      .then(d => setCerts(Array.isArray(d.certs) ? d.certs : []))
      .catch(e => setError(e.message))
  }, [t])

  useEffect(() => {
    load()
  }, [load])

  async function download(serial: string, cn: string) {
    setBusy(serial)
    setError(null)
    setPassword(null)
    try {
      const res = await fetch(`/api/certportal/certs/${encodeURIComponent(serial)}/download`, {
        credentials: 'include',
      })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        throw new Error(data.error || t('certportal.certs.downloadFailed'))
      }
      const pwd = res.headers.get('X-Cert-Password') || ''
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `${cn.replace(/[^a-zA-Z0-9._@-]/g, '_')}.p12`
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
      if (pwd) setPassword({ serial, value: pwd })
      load()
    } catch (e: any) {
      setError(e.message)
    } finally {
      setBusy(null)
    }
  }

  if (error && !certs) return <p className="mt-6 text-sm text-red-600 dark:text-red-400">{error}</p>
  if (!certs) return <CertsLoading />
  if (certs.length === 0) {
    return (
      <p className="mt-6 text-sm text-foreground-secondary">
        {t('certportal.certs.none')}
      </p>
    )
  }

  return (
    <div className="mt-6 grid items-start gap-4 lg:grid-cols-2">
      {error && <p className="text-sm text-red-600 dark:text-red-400 lg:col-span-2">{error}</p>}
      {certs.map(c => (
        <div key={c.serial} className="rounded-lg border border-border-default bg-surface-elevated p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="font-medium text-foreground">{c.storeName || 'Jeffi Stores'}</p>
              {c.adminHost && (
                <p className="text-sm break-all">
                  {t.rich(c.isController ? 'certportal.certs.controllerAt' : 'certportal.certs.adminPanel', {
                    host: c.adminHost,
                    muted: chunks => <span className="text-foreground-muted">{chunks}</span>,
                    link: chunks => (
                      <a
                        href={`https://${c.adminHost}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-medium text-accent-600 dark:text-accent-400 hover:underline"
                      >
                        {chunks}
                      </a>
                    ),
                  })}
                </p>
              )}
              <p className="text-sm text-foreground-secondary">
                {c.commonName}
                {c.label ? ` · ${c.label}` : ''}
                {c.role ? ` · ${roleName(c.role)}` : ''}
              </p>
              <p className="text-xs text-foreground-muted mt-1">
                {c.downloadedAt
                  ? t('certportal.certs.expiresDownloaded', { date: day(c.expiresAt, c.timeZone), downloaded: day(c.downloadedAt, c.timeZone) })
                  : t('certportal.certs.expires', { date: day(c.expiresAt, c.timeZone) })}
              </p>
            </div>
            <span
              className={`px-2.5 py-0.5 rounded-full text-xs font-semibold whitespace-nowrap ${STATUS_STYLE[c.status]}`}
            >
              {t.has(`certportal.status.${c.status}`) ? t(`certportal.status.${c.status}`) : c.status}
            </span>
          </div>

          {c.status === 'available' && c.needsMobile && <MobileStep serial={c.serial} onVerified={load} />}

          {c.status === 'available' && !c.needsMobile && (
            <button
              onClick={() => download(c.serial, c.commonName)}
              disabled={busy === c.serial}
              className="mt-3 w-full px-4 py-2 max-md:min-h-control bg-accent-600 hover:bg-accent-700 text-white rounded-lg font-semibold text-sm transition-colors disabled:opacity-50"
            >
              {busy === c.serial ? t('certportal.certs.downloading') : t('certportal.certs.download')}
            </button>
          )}

          {password?.serial === c.serial && (
            <div className="mt-3 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/20 p-3">
              <p className="text-sm font-medium text-amber-900 dark:text-amber-200">{t('certportal.certs.password')}</p>
              <p className="mt-1 font-mono text-sm text-foreground break-all select-all">{password.value}</p>
              <p className="mt-1 text-xs text-amber-800 dark:text-amber-300">
                {t('certportal.certs.passwordNote')}
              </p>
            </div>
          )}
        </div>
      ))}

      <InstallHelp />
    </div>
  )
}

// Before the first download: the admin's mobile number, confirmed with a code sent on WhatsApp or SMS.
function MobileStep({ serial, onVerified }: { serial: string; onVerified: () => void }) {
  const t = useTranslations('controller.console')
  const [phone, setPhone] = useState('')
  const [otp, setOtp] = useState('')
  const [sentBy, setSentBy] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function call(path: string, body: object) {
    setBusy(true)
    setError(null)
    const res = await fetch(`/api/certportal/mobile/${path}`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }).catch(() => null)
    const data = await res?.json().catch(() => ({}))
    setBusy(false)
    if (!res?.ok) setError(data?.error || t('certportal.mobile.failed'))
    return res?.ok ? data : null
  }

  const input = 'w-full px-3 py-2 max-md:h-control rounded-lg border border-border-secondary bg-surface text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-accent-500'
  const button = 'px-4 py-2 max-md:min-h-control bg-accent-600 hover:bg-accent-700 text-white rounded-lg font-semibold text-sm transition-colors disabled:opacity-50 whitespace-nowrap'
  return (
    <div className="mt-3 rounded-lg border border-border-default bg-surface p-3 space-y-2">
      <p className="text-sm font-medium text-foreground">{t('certportal.mobile.title')}</p>
      <p className="text-xs text-foreground-muted">
        {t('certportal.mobile.hint')}
      </p>
      <div className="flex gap-2">
        <input className={input} type="tel" inputMode="tel" autoComplete="tel" placeholder="+91 98765 43210" value={phone} onChange={e => setPhone(e.target.value)} disabled={busy} />
        <button
          type="button"
          className={button}
          disabled={busy || phone.replace(/\D/g, '').length < 10}
          onClick={async () => {
            const d = await call('send', { serial, phone })
            if (d) setSentBy(d.channel === 'whatsapp' ? 'WhatsApp' : 'SMS')
          }}
        >
          {sentBy ? t('certportal.mobile.sendAgain') : t('certportal.mobile.send')}
        </button>
      </div>
      {sentBy && (
        <>
          <p className="text-xs text-foreground-secondary">{t('certportal.mobile.sent', { channel: sentBy })}</p>
          <div className="flex gap-2">
            <input className={input} inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder={t('certportal.mobile.codePlaceholder')} value={otp} onChange={e => setOtp(e.target.value.replace(/\D/g, ''))} disabled={busy} />
            <button
              type="button"
              className={button}
              disabled={busy || otp.length !== 6}
              onClick={async () => {
                if (await call('verify', { serial, otp })) onVerified()
              }}
            >
              {t('certportal.mobile.verify')}
            </button>
          </div>
        </>
      )}
      {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
    </div>
  )
}

function InstallHelp() {
  const t = useTranslations('controller.console')
  return (
    <details className="mt-2 rounded-lg border border-border-default bg-surface p-4 lg:col-span-2">
      <summary className="cursor-pointer text-sm font-medium text-foreground">{t('certportal.install.title')}</summary>
      <div className="mt-3 space-y-3 text-sm text-foreground-secondary">
        <div>
          <p className="font-medium text-foreground">macOS (Keychain)</p>
          <p>
            {t('certportal.install.mac')}
          </p>
        </div>
        <div>
          <p className="font-medium text-foreground">Windows</p>
          <p>
            {t('certportal.install.windows')}
          </p>
        </div>
        <div>
          <p className="font-medium text-foreground">Chrome / Linux</p>
          <p>
            {t('certportal.install.chrome')}
          </p>
        </div>
        <div>
          <p className="font-medium text-foreground">{t('certportal.install.troubleTitle')}</p>
          <p>
            {t('certportal.install.trouble')}
          </p>
        </div>
      </div>
    </details>
  )
}
