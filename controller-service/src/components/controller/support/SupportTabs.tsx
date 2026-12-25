'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { ArrowLeft } from 'lucide-react'
import CannedReplies from './CannedReplies'
import SupportInbox from './SupportInbox'

/** ?tab= values. 'team' was the Team WhatsApp inbox: old links still open the person (?c=) in the one inbox. */
export type SupportTab = 'inbox' | 'canned' | 'team'

/** The one inbox owns the page; canned replies open as a full-page panel (?tab=canned) with a way back. */
export default function SupportTabs({ me, meName, initialId, initialTab = 'inbox' }: { me: string | null; meName: string | null; initialId?: string | null; initialTab?: SupportTab }) {
  const t = useTranslations('controller.console')
  const [canned, setCanned] = useState(initialTab === 'canned')

  useEffect(() => {
    if (initialTab !== 'team') return
    const url = new URL(window.location.href)
    url.searchParams.delete('tab')
    window.history.replaceState(null, '', url)
  }, [initialTab])

  const showCanned = (on: boolean) => {
    setCanned(on)
    const url = new URL(window.location.href)
    if (on) url.searchParams.set('tab', 'canned')
    else url.searchParams.delete('tab')
    window.history.replaceState(null, '', url)
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className={canned ? 'hidden' : 'min-h-0 flex-1'}>
        <SupportInbox me={me} meName={meName} initialId={initialId} onOpenCanned={() => showCanned(true)} />
      </div>
      {canned && (
        <div className="flex min-h-0 flex-1 flex-col bg-surface-secondary">
          <div className="flex h-14 shrink-0 items-center gap-2 border-b border-border-default bg-surface-elevated px-3">
            <button type="button" onClick={() => showCanned(false)} className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg px-2 text-sm text-foreground-secondary hover:bg-surface-secondary max-md:h-11">
              <ArrowLeft className="h-4 w-4 rtl:rotate-180" aria-hidden /> {t('support.inboxBack')}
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
