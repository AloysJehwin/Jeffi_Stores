'use client'

import { useEffect, useState } from 'react'
import { Loader2, Search, SendHorizontal } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useActionToast } from '@/components/admin/kit/toast'
import { Pill } from '@/components/admin/support/ops-ui'
import type { SupportMessage } from '@/lib/support/types'
import { chatPath, isWindowClosed, wa } from '../api'

interface ChatLink {
  kind: 'offer' | 'collection'
  id: string
  title: string
  subtitle: string | null
}

interface Props {
  chatId: string
  canWrite: boolean
  onSent: (messages: SupportMessage[]) => void
  onWindowClosed: () => void
}

/** The picker's Links tab: live offers and collections, each sent as one short link. */
export default function LinksTab({ chatId, canWrite, onSent, onWindowClosed }: Props) {
  const t = useTranslations('admin.customers')
  const toast = useActionToast()
  const [q, setQ] = useState('')
  const [links, setLinks] = useState<ChatLink[]>([])
  const [busy, setBusy] = useState(true)
  const [sending, setSending] = useState<string | null>(null)

  useEffect(() => {
    let dead = false
    setBusy(true)
    const timer = setTimeout(async () => {
      const r = await wa.api<{ links: ChatLink[] }>(chatPath(chatId, `links${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ''}`))
      if (dead) return
      setLinks(r.ok ? r.data.links ?? [] : [])
      setBusy(false)
    }, q ? 250 : 0)
    return () => {
      dead = true
      clearTimeout(timer)
    }
  }, [chatId, q])

  const send = async (l: ChatLink) => {
    if (sending) return
    setSending(`${l.kind}:${l.id}`)
    const r = await wa.api<{ message: SupportMessage }>(chatPath(chatId, 'links'), 'POST', { kind: l.kind, id: l.id })
    setSending(null)
    if (r.ok) {
      onSent(r.data.message ? [r.data.message] : [])
      toast.success(t('waThread.links.sent'))
    } else if (isWindowClosed(r)) onWindowClosed()
    else toast.error(r.error ?? t('waThread.links.failed'))
  }

  return (
    <div className="space-y-2">
      <div className="relative">
        <Search className="w-4 h-4 absolute start-2.5 top-1/2 -translate-y-1/2 text-foreground-muted" />
        <input value={q} onChange={e => setQ(e.target.value)} placeholder={t('waThread.links.search')} aria-label={t('waThread.links.search')} className="w-full h-9 max-md:h-control ps-8 pe-8 rounded-lg border border-border-default bg-surface-elevated text-sm text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-primary-400" />
        {busy && <Loader2 className="w-4 h-4 absolute end-2.5 top-1/2 -translate-y-1/2 animate-spin text-foreground-muted" />}
      </div>
      <ul aria-label={t('waThread.links.list')} className="space-y-0.5">
        {!busy && links.length === 0 && <li className="px-2 py-1.5 text-xs text-foreground-muted">{t('waThread.links.empty')}</li>}
        {links.map(l => (
          <li key={`${l.kind}:${l.id}`} className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-surface-secondary">
            <span className="min-w-0 flex-1">
              <span className="block text-xs font-medium text-foreground truncate">{l.title}</span>
              <span className="flex flex-wrap items-center gap-1.5 mt-0.5">
                <Pill tone={l.kind === 'offer' ? 'amber' : 'muted'}>{l.kind === 'offer' ? t('waThread.links.offer') : t('waThread.links.collection')}</Pill>
                {l.subtitle && <span className="text-[11px] text-foreground-muted truncate">{l.subtitle}</span>}
              </span>
            </span>
            {canWrite && (
              <button type="button" onClick={() => void send(l)} disabled={!!sending} aria-label={t('waThread.links.sendTo', { title: l.title })} className="shrink-0 h-control px-3 rounded-lg bg-primary-500 hover:bg-primary-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-40 whitespace-nowrap">
                {sending === `${l.kind}:${l.id}` ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <SendHorizontal className="w-3.5 h-3.5" />}
                {t('waThread.links.send')}
              </button>
            )}
          </li>
        ))}
      </ul>
      <p className="text-[11px] text-foreground-muted">{t('waThread.links.note')}</p>
    </div>
  )
}
