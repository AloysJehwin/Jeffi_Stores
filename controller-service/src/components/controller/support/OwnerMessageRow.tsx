'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Paperclip } from 'lucide-react'
import { Badge } from '@/components/admin/kit/core'
import type { OwnerMessage } from '@controller/lib/owner-support/types'
import Translated from './Translated'
import { useClock } from './TeamWaMessageRow'

/** One owner support message: the owner's, a team reply or note, or a system line. A failed reply offers a retry;
 *  `mark` (the channel in the All view) goes first on its line; `translation`, the owner's words in the member's language. */
export default function OwnerMessageRow({ m, me, mark, translation, retryError, onRetry }: { m: OwnerMessage; me: string | null; mark?: ReactNode; translation?: string; retryError?: string; onRetry?: (m: OwnerMessage) => void }) {
  const t = useTranslations('controller.console')
  const clock = useClock()

  if (m.sender === 'system') {
    return (
      <p data-history-key={m.id} className="break-words text-center text-[11px] text-foreground-muted">
        {m.body}
      </p>
    )
  }
  const note = m.kind === 'note'
  const mine = m.sender === 'admin'
  const bubble = note
    ? 'bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800/50 text-foreground rounded-ee-md'
    : mine
      ? 'bg-primary-100 dark:bg-primary-900/40 text-foreground rounded-ee-md'
      : 'bg-surface-elevated border border-border-default text-foreground rounded-es-md'
  return (
    <div data-history-key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
      <div className={`min-w-0 max-w-[85%] rounded-2xl px-3 py-1.5 text-sm ${bubble}`}>
        {note && <p className="mb-0.5 text-[10px] font-semibold uppercase tracking-wide text-foreground-muted">{t('support.conversation.internalNote')}</p>}
        <Translated text={m.body} translation={translation} className="whitespace-pre-wrap break-words" />
        {m.attachments.length > 0 && (
          <ul className="mt-1 space-y-0.5">
            {m.attachments.map((a, i) => (
              <li key={i} className="flex items-center gap-1 text-xs text-foreground-muted">
                <Paperclip className="h-3 w-3 shrink-0" aria-hidden /> <span className="min-w-0 break-all">{a.name ?? t('support.conversation.attachment')}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] text-foreground-muted">
          {mark}
          {mine && <span>{m.authorId && m.authorId === me ? t('support.you') : m.authorName ?? t('support.conversation.team')}</span>}
          <span title={m.createdAt}>{clock(m.createdAt)}</span>
          {m.aiDrafted && <Badge tone="blue">{t('support.conversation.aiDraft')}</Badge>}
          {m.viaTemplate && <Badge tone="blue">{t('teamWa.thread.template')}</Badge>}
          {mine && !note && m.status === 'sending' && <span>{t('support.conversation.sending')}</span>}
          {mine && !note && m.status === 'sent' && <span>{t('support.conversation.sent')}</span>}
          {mine && !note && m.status === 'captured' && <span>{t('teamWa.msgStatus.captured')}</span>}
        </p>
        {mine && !note && m.status === 'failed' && (
          <div role="alert" className="mt-1.5 break-words rounded-lg border border-red-500/30 bg-red-500/5 px-2 py-1.5 text-xs text-red-600 dark:text-red-400">
            <p className="font-medium">{t('support.conversation.couldNotSend')}</p>
            {m.error && <p>{m.error}</p>}
            {retryError && <p>{retryError}</p>}
            {onRetry && (
              <button type="button" onClick={() => onRetry(m)} className="mt-1 control-xs max-md:h-control max-md:px-3 border border-red-500/40 hover:bg-red-500/10">
                {t('support.conversation.retry')}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
