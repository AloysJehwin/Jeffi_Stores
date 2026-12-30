'use client'

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Sparkles, X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import type { SupportSession } from '@/lib/support/types'
import { Section } from './ops-ui'

const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect

type Handoff = Pick<SupportSession, 'handoffReason' | 'handoffSummary'>

function useTitle(s: Handoff) {
  const t = useTranslations('admin.customers')
  return s.handoffReason ? t('support.conversation.handedOverReason', { reason: s.handoffReason }) : t('support.conversation.handedOver')
}

/** The assistant's handover note over the chat: two lines at most, "more" opens the rest, "×" closes it. The whole
 *  text stays in the customer panel (HandoffDetails). */
export default function HandoffNote({ session, onClose }: { session: Handoff; onClose: () => void }) {
  const t = useTranslations('admin.customers')
  const title = useTitle(session)
  const [open, setOpen] = useState(false)
  const [cut, setCut] = useState(false)
  const text = useRef<HTMLParagraphElement>(null)
  useIsoLayoutEffect(() => {
    const el = text.current
    if (!el || open) return
    const measure = () => setCut(el.scrollHeight > el.clientHeight + 1)
    measure()
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    ro?.observe(el)
    return () => ro?.disconnect()
  }, [open, title, session.handoffSummary])
  return (
    <div role="note" className="flex shrink-0 items-start gap-2 border-b border-amber-200 bg-amber-50 py-1.5 ps-3 pe-1.5 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-900/15 dark:text-amber-200">
      <Sparkles aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      <p ref={text} className={`min-w-0 flex-1 leading-4 [overflow-wrap:anywhere] ${open ? 'max-h-40 overflow-y-auto whitespace-pre-wrap' : 'line-clamp-2'}`}>
        <span className="font-semibold">{title}</span>
        {session.handoffSummary && (
          <>
            {' · '}
            <span>{session.handoffSummary}</span>
          </>
        )}
      </p>
      {(cut || open) && (
        <button type="button" onClick={() => setOpen(v => !v)} aria-expanded={open} className="-my-1 h-control shrink-0 whitespace-nowrap rounded-md px-1.5 font-semibold hover:underline max-md:relative max-md:hit-44">
          {open ? t('support.handoffNote.less') : t('support.handoffNote.more')}
        </button>
      )}
      <button
        type="button"
        onClick={onClose}
        aria-label={t('support.handoffNote.close')}
        title={t('support.handoffNote.close')}
        className="-my-1 flex h-control w-control shrink-0 items-center justify-center rounded-full hover:bg-amber-100 dark:hover:bg-amber-900/30 max-md:relative max-md:hit-44"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  )
}

/** The handover note in full, for the customer panel: still there after the note over the chat was closed. */
export function HandoffDetails({ session }: { session: Handoff }) {
  const t = useTranslations('admin.customers')
  const title = useTitle(session)
  if (!session.handoffReason && !session.handoffSummary) return null
  return (
    <div className="max-h-[40%] shrink-0 overflow-y-auto">
      <Section title={t('support.handoffNote.title')}>
        <p className="text-xs font-semibold text-foreground [overflow-wrap:anywhere]">{title}</p>
        {session.handoffSummary && <p className="whitespace-pre-wrap text-xs text-foreground-secondary [overflow-wrap:anywhere]">{session.handoffSummary}</p>}
      </Section>
    </div>
  )
}
