'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { ArrowLeft } from 'lucide-react'
import OwnerInbox from './OwnerInbox'
import CannedReplies from './CannedReplies'

type Tab = 'inbox' | 'canned'

/** The inbox owns the page; canned replies open as a full-page panel (?tab=canned) with a way back. */
export default function SupportTabs({ me, meName, initialId, initialTab = 'inbox' }: { me: string | null; meName: string | null; initialId?: string | null; initialTab?: Tab }) {
  const t = useTranslations('controller.console')
  const [tab, setTab] = useState<Tab>(initialTab)
  const pick = (next: Tab) => {
    setTab(next)
    const url = new URL(window.location.href)
    if (next === 'inbox') url.searchParams.delete('tab')
    else url.searchParams.set('tab', next)
    window.history.replaceState(null, '', url)
  }
  return (
    <div className="h-full min-h-0">
      <div className={tab === 'inbox' ? 'h-full min-h-0' : 'hidden'}>
        <OwnerInbox me={me} meName={meName} initialId={initialId} onOpenCanned={() => pick('canned')} />
      </div>
      {tab === 'canned' && (
        <div className="flex h-full min-h-0 flex-col bg-surface-secondary">
          <div className="flex h-14 shrink-0 items-center gap-2 border-b border-border-default bg-surface-elevated px-3">
            <button type="button" onClick={() => pick('inbox')} className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg px-2 text-sm text-foreground-secondary hover:bg-surface-secondary">
              <ArrowLeft className="h-4 w-4" /> {t('support.inboxBack')}
            </button>
            <h1 className="text-sm font-semibold text-foreground">{t('support.cannedReplies')}</h1>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-4">
            <CannedReplies />
          </div>
        </div>
      )}
    </div>
  )
}
