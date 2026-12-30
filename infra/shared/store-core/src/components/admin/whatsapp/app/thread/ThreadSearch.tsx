'use client'

import { useEffect, useRef, useState } from 'react'
import { Loader2, Search, X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import Popover from '@/components/ui/Popover'
import { dayLabel } from '@/components/chat/format'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import type { MessageHit } from '@/lib/support/types'
import Highlight from '../Highlight'
import { chatPath, wa } from './api'

/** Inline in-chat search: a field with an attached dropdown of hits; picking one hands its message id up. */
export default function ThreadSearch({ chatId, onPick, onClose }: { chatId: string; onPick: (messageId: string) => void; onClose: () => void }) {
  const { timeZone, country } = useStoreConfig().region ?? {}
  const t = useTranslations('admin.customers')
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<MessageHit[]>([])
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState(false)
  const seq = useRef(0)
  const field = useRef<HTMLDivElement>(null)
  const term = q.trim()

  useEffect(() => {
    if (term.length < 2) {
      setHits([])
      setBusy(false)
      return
    }
    const mine = ++seq.current
    setBusy(true)
    const timer = setTimeout(async () => {
      const r = await wa.api<{ hits: MessageHit[] }>(chatPath(chatId, `search?q=${encodeURIComponent(term)}`))
      if (seq.current !== mine) return
      setHits(r.ok ? r.data.hits ?? [] : [])
      setBusy(false)
    }, 300)
    return () => clearTimeout(timer)
  }, [term, chatId])

  return (
    <div className="shrink-0 border-b border-border-default bg-surface-elevated px-2 sm:px-3 py-1.5">
      <div ref={field} className="flex items-center gap-2 rounded-lg border border-border-default bg-surface px-2 h-9 max-md:h-control">
        <Search className="w-4 h-4 shrink-0 text-foreground-muted" aria-hidden />
        <input
          autoFocus
          value={q}
          onChange={e => { setQ(e.target.value); setOpen(true) }}
          onFocus={() => setOpen(true)}
          onKeyDown={e => e.key === 'Escape' && onClose()}
          placeholder={t('waThread.search.label')}
          aria-label={t('waThread.search.label')}
          className="min-w-0 flex-1 bg-transparent text-sm text-foreground placeholder:text-foreground-muted outline-none"
        />
        {busy && <Loader2 className="w-3.5 h-3.5 animate-spin text-foreground-muted" aria-hidden />}
        <button type="button" onClick={onClose} aria-label={t('waThread.search.close')} className="h-6 w-6 shrink-0 rounded-full flex items-center justify-center text-foreground-secondary hover:bg-surface-secondary max-md:relative max-md:hit-44">
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
      {open && term.length >= 2 && !busy && (
        <Popover as="ul" open anchor={field} placement="bottom-start" sameWidth role="listbox" aria-label={t('waThread.search.results')} className="max-h-72 overflow-y-auto rounded-xl border border-border-default bg-surface-elevated shadow-xl">
          {hits.length === 0 && <li className="px-3 py-2 text-xs text-foreground-muted">{t('waThread.search.empty')}</li>}
          {hits.map(h => (
            <li key={h.messageId} role="option" aria-selected={false}>
              <button type="button" onClick={() => { setOpen(false); onPick(h.messageId) }} className="w-full text-start px-3 py-1.5 max-md:min-h-control hover:bg-surface-secondary">
                <span className="block text-[11px] text-foreground-muted">{dayLabel(h.at, undefined, 'en', undefined, timeZone, country)}</span>
                <span className="block text-xs text-foreground break-words"><Highlight text={h.snippet} q={term} className="bg-amber-200 dark:bg-amber-700/50 text-foreground rounded-sm px-0.5" /></span>
              </button>
            </li>
          ))}
        </Popover>
      )}
    </div>
  )
}
