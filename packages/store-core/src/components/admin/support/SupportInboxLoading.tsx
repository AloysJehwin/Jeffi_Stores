import { MessagesSquare } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { Sk } from '@/components/admin/kit/skeleton'

// Server-safe placeholders for the support inbox; labels mirror SupportInbox's filters.
// i18n-keys: admin.customers.support.filter.*
// i18n-keys: admin.customers.support.channel.*
const FILTERS = ['needs_human', 'approval', 'mine', 'ai', 'open', 'closed'] as const
const CHANNELS = ['all', 'web', 'app', 'whatsapp', 'email'] as const

/** Conversation rows while the list loads. */
export function SessionRowsLoading({ rows = 7 }: { rows?: number }) {
  return (
    <>
      {Array.from({ length: rows }).map((_, i) => (
        <li key={i} className="flex items-center gap-3 px-3 py-2.5" aria-hidden>
          <Sk className="h-11 w-11 shrink-0 rounded-full" />
          <span className="min-w-0 flex-1 space-y-2">
            <Sk className={`h-3.5 ${i % 2 ? 'w-1/2' : 'w-2/3'}`} />
            <Sk className="h-3 w-4/5" />
          </span>
        </li>
      ))}
    </>
  )
}

/** Message bubbles while a conversation loads. */
export function MessagesLoading() {
  return (
    <div className="space-y-3 p-4" aria-hidden>
      {['w-2/3', 'ml-auto w-1/2', 'w-3/5', 'ml-auto w-2/5', 'w-1/2'].map((w, i) => (
        <Sk key={i} className={`h-10 rounded-2xl ${w}`} />
      ))}
    </div>
  )
}

/** A conversation pane (header, then messages) while it loads. */
export function ConversationLoading() {
  const t = useTranslations('admin.customers')
  return (
    <div className="flex h-full min-h-0 flex-1 flex-col" role="status" aria-busy="true" aria-label={t('support.conversation.loading')}>
      <div className="flex items-center gap-3 border-b border-border-default bg-surface-elevated px-3 py-2.5 sm:px-4">
        <Sk className="h-9 w-9 shrink-0 rounded-full" />
        <div className="min-w-0 flex-1 space-y-1.5">
          <Sk className="h-4 w-40" />
          <Sk className="h-3 w-28" />
        </div>
        <Sk className="h-8 w-24 rounded-lg" />
      </div>
      <div className="min-h-0 flex-1 overflow-hidden">
        <MessagesLoading />
      </div>
    </div>
  )
}

/** The whole inbox in its three-pane shape (list header, search, chips, rows, the empty thread) for the page's loading screen. */
export default function SupportInboxLoading() {
  const t = useTranslations('admin.customers')
  const chip = (on: boolean) => `inline-flex h-7 shrink-0 items-center whitespace-nowrap rounded-full px-3 text-xs font-medium ${on ? 'bg-primary-500/15 text-primary-700 dark:text-primary-300' : 'bg-surface-secondary text-foreground-secondary'}`
  return (
    <div className="flex h-full min-h-0 bg-surface-elevated" aria-busy="true" aria-label={t('support.inbox.loading')}>
      <aside className="flex min-h-0 w-full shrink-0 flex-col border-r border-border-default lg:w-[300px] min-[1400px]:w-[340px]">
        <div className="flex h-14 shrink-0 items-center gap-3 border-b border-border-default px-3">
          <div className="min-w-0 flex-1 space-y-1.5">
            <p className="truncate text-sm font-semibold text-foreground">{t('support.title')}</p>
            <Sk className="h-3 w-24" />
          </div>
          <Sk className="h-9 w-9 rounded-full" />
        </div>
        <div className="space-y-2 px-3 pb-2 pt-2.5">
          <Sk className="h-9 w-full rounded-lg" />
          <div className="-mx-3 flex gap-1.5 overflow-hidden px-3">
            {FILTERS.map(f => (
              <span key={f} className={chip(f === 'open')}>{t(`support.filter.${f}`)}</span>
            ))}
          </div>
          <div className="-mx-3 flex gap-1.5 overflow-hidden px-3">
            {CHANNELS.map(c => (
              <span key={c} className={chip(c === 'all')}>{t(`support.channel.${c}`)}</span>
            ))}
          </div>
        </div>
        <ul className="min-h-0 flex-1 overflow-hidden border-t border-border-default">
          <SessionRowsLoading />
        </ul>
      </aside>
      <section className="hidden min-h-0 min-w-0 flex-1 flex-col items-center justify-center gap-3 bg-surface-secondary p-8 text-center lg:flex">
        <MessagesSquare className="h-8 w-8 text-foreground-muted opacity-60" />
        <p className="max-w-sm text-sm text-foreground-muted">{t('support.inbox.emptyBody')}</p>
      </section>
    </div>
  )
}
