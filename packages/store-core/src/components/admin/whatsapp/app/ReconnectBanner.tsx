'use client'

import { AlertTriangle, RefreshCw } from 'lucide-react'
import type { WhatsAppConnection } from '@/lib/support/inbox-types'
import type { WaMe } from './context'
import { useEmbeddedSignup } from './useEmbeddedSignup'

const day = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })

/** Above the client when the store's Meta link has lapsed or lapses within a week: the owner re-runs Embedded Signup for the same number. */
export default function ReconnectBanner({ connection, me, onLinked }: { connection: WhatsAppConnection; me: WaMe; onLinked: (c: WhatsAppConnection) => void }) {
  const c = connection.connected
  const t = c?.token
  const manage = me.isOwner && me.canWrite && connection.canManage
  const signup = useEmbeddedSignup(connection, onLinked, c?.mode)
  if (!c || !t || (!t.needsReconnect && !t.expiringSoon)) return null
  const lapsed = t.needsReconnect
  const text = lapsed
    ? `WhatsApp is disconnected${t.reason ? ` (${t.reason.replace(/\.$/, '')})` : ''}: messages can't be sent or received until the link is renewed.`
    : `The WhatsApp link expires on ${day(t.expiresAt!)}. Renew it now so messages keep flowing.`
  return (
    <div role="alert" className={`flex flex-wrap items-center gap-x-3 gap-y-2 border-b px-4 py-2.5 text-sm ${lapsed ? 'border-red-200 bg-red-50 text-red-800 dark:border-red-900/50 dark:bg-red-900/20 dark:text-red-300' : 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/50 dark:bg-amber-900/20 dark:text-amber-200'}`}>
      <AlertTriangle className="h-4 w-4 shrink-0" />
      <p className="min-w-0 flex-1">{text}</p>
      {manage ? (
        <button type="button" onClick={signup.start} disabled={!!signup.busy} className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-primary-500 px-3 text-xs font-semibold text-white hover:bg-primary-600 disabled:opacity-60">
          <RefreshCw className={`h-3.5 w-3.5 ${signup.busy ? 'animate-spin' : ''}`} />
          {signup.busy === 'opening' ? 'Waiting for WhatsApp…' : signup.busy === 'saving' ? 'Reconnecting…' : 'Reconnect WhatsApp'}
        </button>
      ) : (
        <span className="text-xs">Ask the store owner to reconnect WhatsApp.</span>
      )}
      {manage && signup.busy === 'opening' && (
        <button type="button" onClick={signup.cancel} className="shrink-0 text-xs font-semibold underline-offset-2 hover:underline">
          Cancel
        </button>
      )}
      {signup.notice && <p className="w-full text-xs">{signup.notice.text}</p>}
    </div>
  )
}
