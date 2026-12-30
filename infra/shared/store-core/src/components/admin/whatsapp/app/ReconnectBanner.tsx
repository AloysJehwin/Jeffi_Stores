'use client'

import { AlertTriangle, RefreshCw } from 'lucide-react'
import { useLocale, useTranslations } from 'next-intl'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { formatDate } from '@jeffi/i18n'
import type { WhatsAppConnection } from '@/lib/support/inbox-types'
import type { WaMe } from './context'
import { useEmbeddedSignup } from './useEmbeddedSignup'

const day = (iso: string, locale: string, timeZone?: string) => formatDate(iso, locale, { day: 'numeric', month: 'short', year: 'numeric' }, timeZone)

/** Above the client when the store's Meta link has lapsed or lapses within a week: the owner re-runs Embedded Signup for the same number. */
export default function ReconnectBanner({ connection, me, onLinked }: { connection: WhatsAppConnection; me: WaMe; onLinked: (c: WhatsAppConnection) => void }) {
  const c = connection.connected
  const token = c?.token
  const t = useTranslations('admin.customers')
  const locale = useLocale()
  const timeZone = useStoreConfig().region?.timeZone
  const manage = me.isOwner && me.canWrite && connection.canManage
  const signup = useEmbeddedSignup(connection, onLinked, c?.mode)
  if (!c || !token || (!token.needsReconnect && !token.expiringSoon)) return null
  const lapsed = token.needsReconnect
  const text = !lapsed
    ? t('waApp.reconnect.expires', { date: day(token.expiresAt!, locale, timeZone) })
    : token.reason
      ? t('waApp.reconnect.disconnectedReason', { reason: token.reason.replace(/\.$/, '') })
      : t('waApp.reconnect.disconnected')
  return (
    <div role="alert" className={`flex flex-wrap items-center gap-x-3 gap-y-2 border-b px-4 py-2.5 text-sm ${lapsed ? 'border-red-200 bg-red-50 text-red-800 dark:border-red-900/50 dark:bg-red-900/20 dark:text-red-300' : 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/50 dark:bg-amber-900/20 dark:text-amber-200'}`}>
      <AlertTriangle className="h-4 w-4 shrink-0" />
      <p className="min-w-0 flex-1">{text}</p>
      {manage ? (
        <button type="button" onClick={signup.start} disabled={!!signup.busy} className="inline-flex h-control shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-primary-500 px-3 text-xs font-semibold text-white hover:bg-primary-600 disabled:opacity-60">
          <RefreshCw className={`h-3.5 w-3.5 ${signup.busy ? 'animate-spin' : ''}`} />
          {signup.busy === 'opening' ? t('waApp.waiting') : signup.busy === 'saving' ? t('waApp.reconnect.reconnecting') : t('waApp.reconnect.reconnect')}
        </button>
      ) : (
        <span className="text-xs">{t('waApp.reconnect.askOwner')}</span>
      )}
      {manage && signup.busy === 'opening' && (
        <button type="button" onClick={signup.cancel} className="shrink-0 text-xs font-semibold underline-offset-2 hover:underline">
          {t('waApp.cancel')}
        </button>
      )}
      {signup.notice && <p className="w-full text-xs">{signup.notice.text}</p>}
    </div>
  )
}
