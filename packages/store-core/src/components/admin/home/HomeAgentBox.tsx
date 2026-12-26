'use client'

import type { ReactNode } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { ExternalLink, Plus, Sparkles } from 'lucide-react'
import AgentChatPanel from '@/components/admin/agent/AgentChatPanel'
import { useAdminAgent } from '@/contexts/AdminAgentContext'
import { useAdminHost } from '@/contexts/AdminHostContext'
import { RequireWrite } from '@/contexts/AdminScopesContext'
import { ap } from '@/lib/shared/admin-path'
import { FOLD_INNER, fold } from './HomePrompts'

// The admin agent, in the page: the shared chat with Home's start content around the composer.
// Once the conversation has messages the start content folds away and a slim header (New chat, Open full agent) takes its place.

interface Props {
  /** Above the composer on a phone, below it from md up. */
  cards: ReactNode
  /** Above the transcript: mark, greeting, day line. */
  start: ReactNode
  /** Under the composer: glance pills and shortcuts. */
  extras: ReactNode
  /** The full agent page link: a path, or null for none (default the admin's /admin/agent). */
  fullHref?: string | null
  /** No write-scope gate on approvals (a panel without approvals). */
  plain?: boolean
  /** The composer's hint. */
  placeholder?: string
}

export default function HomeAgentBox({ cards, start, extras, fullHref, plain, placeholder }: Props) {
  const t = useTranslations('admin.core')
  const { chat } = useAdminAgent()
  const host = useAdminHost()
  const started = chat.turns.length > 0
  const btn = 'rounded-full p-2 text-foreground-muted transition-colors hover:bg-surface-secondary hover:text-foreground'
  const full = fullHref === undefined ? ap(`/admin/agent${chat.conversationId ? `?c=${chat.conversationId}` : ''}`, host) : fullHref
  const folded = (open: boolean, cls: string, children: ReactNode) => (
    <div aria-hidden={!open} className={`${fold(open)} ${cls}`}>
      <div className={FOLD_INNER}>{children}</div>
    </div>
  )
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div aria-hidden={!started} className={fold(started)}>
        <div className="min-h-0 overflow-hidden">
          <div className="mx-auto flex w-full max-w-3xl items-center gap-2 px-3 max-md:px-4 py-1.5">
            <Sparkles className="h-4 w-4 text-fuchsia-600 dark:text-fuchsia-300" aria-hidden="true" />
            <h2 className="min-w-0 flex-1 truncate text-xs font-semibold text-foreground">{t('agent.assistant')}</h2>
            <button type="button" onClick={chat.reset} className={btn} title={t('agent.newChat')} aria-label={t('agent.newChat')}>
              <Plus className="h-4 w-4" />
            </button>
            {full && (
              <Link href={full} className={btn} title={t('home.openAgent')} aria-label={t('home.openAgent')}>
                <ExternalLink className="h-4 w-4" />
              </Link>
            )}
          </div>
        </div>
      </div>
      <AgentChatPanel
        chat={chat}
        variant="home"
        showHistory={false}
        placeholder={placeholder}
        approveWrapper={plain ? undefined : node => <RequireWrite scope="agent:write">{node}</RequireWrite>}
        empty={null}
        before={folded(!started, `max-md:[order:-2] ${started ? '' : 'max-md:mt-auto'}`, start)}
        aboveComposer={folded(!started, 'md:[order:2]', cards)}
        belowComposer={folded(!started, `md:order-3 max-md:[order:-1] ${started ? '' : 'max-md:mb-auto'}`, extras)}
      />
    </div>
  )
}
