'use client'

import { MessageCircle, QrCode, ShieldCheck, Smartphone } from 'lucide-react'
import { useLocale, useTranslations } from 'next-intl'
import { ltrText } from '@jeffi/i18n'
import { Banner, btnPrimary, inputCls } from '@/components/admin/kit'
import type { WhatsAppConnection } from '@/lib/support/inbox-types'
import type { WaMe } from './context'
import { useEmbeddedSignup, type SignupMode } from './useEmbeddedSignup'

// i18n-keys: admin.customers.waApp.link.steps.*
const STEPS = [
  { icon: Smartphone, key: 'number' },
  { icon: QrCode, key: 'approve' },
  { icon: ShieldCheck, key: 'chat' },
]

/** The page's first screen when no number is linked: explains the one-minute flow and starts Meta's Embedded Signup. */
export default function LinkPanel({ connection, me, onLinked }: { connection: WhatsAppConnection; me: WaMe; onLinked: (c: WhatsAppConnection) => void }) {
  const t = useTranslations('admin.customers')
  const locale = useLocale()
  const manage = me.isOwner && me.canWrite && connection.canManage
  const { mode, setMode, pin, setPin, busy, notice, start, cancel } = useEmbeddedSignup(connection, onLinked)

  const choice = (m: SignupMode, title: string, text: string) => (
    <button
      type="button"
      onClick={() => setMode(m)}
      disabled={!manage || !!busy}
      aria-pressed={mode === m}
      className={`min-w-0 rounded-xl border px-4 py-3 text-start text-sm transition-colors disabled:opacity-60 ${mode === m ? 'border-primary-500 bg-primary-500/5 ring-1 ring-primary-500/40' : 'border-border-default hover:bg-surface-secondary'}`}
    >
      <span className="block font-medium text-foreground">{title}</span>
      <span className="mt-0.5 block text-xs text-foreground-muted">{text}</span>
    </button>
  )

  return (
    <div className="h-full overflow-y-auto bg-surface-secondary p-4 sm:p-8">
      <div data-card="" className="mx-auto w-full max-w-2xl rounded-2xl border border-border-default bg-surface-elevated p-5 shadow-sm sm:p-8 max-md:p-4 max-md:rounded-xl">
        <div className="flex items-center gap-3">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-primary-500/10 text-primary-600 dark:text-primary-400">
            <MessageCircle className="h-6 w-6" />
          </span>
          <div className="min-w-0">
            <h1 className="text-xl font-semibold text-foreground">{t('waApp.link.title')}</h1>
            <p className="text-sm text-foreground-muted">{t('waApp.link.intro')}</p>
          </div>
        </div>

        <ol className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
          {STEPS.map(({ icon: Icon, key }, i) => (
            <li key={key} className="min-w-0 rounded-xl bg-surface-secondary p-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-foreground-secondary">
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-surface-elevated text-[11px]">{i + 1}</span>
                <Icon className="h-3.5 w-3.5" />
              </div>
              <p className="mt-2 text-sm font-medium text-foreground">{t(`waApp.link.steps.${key}.title`)}</p>
              <p className="mt-0.5 text-xs text-foreground-muted">{t(`waApp.link.steps.${key}.text`)}</p>
            </li>
          ))}
        </ol>

        {!connection.configured ? (
          <div data-card="" className="mt-6 rounded-xl border border-border-default p-4">
            <p className="text-sm text-foreground">{t('waApp.link.notSetUp')}</p>
            <p className="mt-1 text-xs text-foreground-muted">{t('waApp.link.notSetUpHint')}</p>
            {me.isOwner && connection.missing.length > 0 && (
              <div className="mt-3 min-w-0 text-xs text-foreground-muted">
                <p>{t('waApp.link.missing')}</p>
                <ul className="mt-1 flex min-w-0 flex-wrap gap-1.5">
                  {connection.missing.map(k => (
                    <li key={k} className="min-w-0 max-w-full">
                      <code dir="ltr" className="block rounded bg-surface-secondary px-1 py-0.5 font-mono [overflow-wrap:anywhere]">{k}</code>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        ) : (
          <div className="mt-6">
            {connection.otherProvider && (
              <div className="mb-4">
                <Banner ok>
                  {t('waApp.link.otherProvider', { number: ltrText(connection.otherProvider.number, locale) })}
                </Banner>
              </div>
            )}
            <div data-tour="whatsapp.choices" className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {choice('coexistence', t('waApp.link.coexistenceTitle'), t('waApp.link.coexistenceText'))}
              {choice('cloud', t('waApp.link.cloudTitle'), t('waApp.link.cloudText'))}
            </div>
            {mode === 'cloud' && (
              <div className="mt-3 max-w-xs">
                <label className="block text-xs text-foreground-muted" htmlFor="wa-pin">{t('waApp.link.pin')}</label>
                <input id="wa-pin" className={`${inputCls} mt-1 tabular-nums`} inputMode="numeric" maxLength={6} value={pin} disabled={!manage || !!busy} onChange={e => setPin(e.target.value.replace(/\D/g, ''))} placeholder="000000" />
                <p className="mt-1 text-xs text-foreground-muted">{t('waApp.link.pinHint')}</p>
              </div>
            )}
            <div data-tour="whatsapp.link" className="mt-5 flex flex-wrap items-center gap-3">
              <button type="button" className={`${btnPrimary} !px-5`} disabled={!manage || !!busy} onClick={start}>
                {busy === 'opening' ? t('waApp.waiting') : busy === 'saving' ? t('waApp.link.linking') : t('waApp.link.link')}
              </button>
              {busy === 'opening' && (
                <button type="button" className="text-sm font-medium text-foreground-muted hover:text-foreground" onClick={cancel}>
                  {t('waApp.cancel')}
                </button>
              )}
              {!manage && <span className="text-xs text-foreground-muted">{t('waApp.link.ownerOnly')}</span>}
            </div>
            {busy === 'opening' && (
              <p className="mt-3 text-xs text-foreground-muted">
                {mode === 'coexistence' ? t('waApp.link.openQr') : t('waApp.link.openOtp')}
              </p>
            )}
            {busy === 'saving' && <p className="mt-3 text-xs text-foreground-muted">{t('waApp.link.checking')}</p>}
            {notice && <div className="mt-3"><Banner ok={notice.ok}>{notice.text}</Banner></div>}
          </div>
        )}
      </div>
    </div>
  )
}
