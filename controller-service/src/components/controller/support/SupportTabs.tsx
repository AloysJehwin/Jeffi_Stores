'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { ArrowLeft } from 'lucide-react'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import OwnerInbox from './OwnerInbox'
import CannedReplies from './CannedReplies'
import TeamWaInbox from './TeamWaInbox'

export type SupportTab = 'inbox' | 'canned' | 'team'
type Inbox = 'inbox' | 'team'

/** The inbox owns the page: store owners, or Team WhatsApp (?tab=team); canned replies open as a full-page panel
 *  (?tab=canned) with a way back. */
export default function SupportTabs({ me, meName, initialId, initialTab = 'inbox' }: { me: string | null; meName: string | null; initialId?: string | null; initialTab?: SupportTab }) {
  const t = useTranslations('controller.console')
  const [tab, setTab] = useState<SupportTab>(initialTab)
  // The Team inbox mounts on first visit and stays, like the owners' one.
  const [teamSeen, setTeamSeen] = useState(initialTab === 'team')
  const pick = (next: SupportTab) => {
    setTab(next)
    if (next === 'team') setTeamSeen(true)
    const url = new URL(window.location.href)
    if (next === 'inbox') url.searchParams.delete('tab')
    else url.searchParams.set('tab', next)
    url.searchParams.delete('c')
    window.history.replaceState(null, '', url)
  }
  return (
    <div className="flex h-full min-h-0 flex-col">
      {tab !== 'canned' && (
        <div className="flex shrink-0 items-center border-b border-border-default bg-surface-elevated px-3 py-1.5">
          <SegmentedControl<Inbox>
            ariaLabel={t('teamWa.tabs.label')}
            value={tab === 'team' ? 'team' : 'inbox'}
            onChange={pick}
            options={[
              { value: 'inbox', label: t('teamWa.tabs.owners') },
              { value: 'team', label: t('teamWa.tabs.team') },
            ]}
          />
        </div>
      )}
      <div className={tab === 'inbox' ? 'min-h-0 flex-1' : 'hidden'}>
        <OwnerInbox me={me} meName={meName} initialId={initialTab === 'team' ? null : initialId} onOpenCanned={() => pick('canned')} />
      </div>
      {teamSeen && (
        <div className={tab === 'team' ? 'min-h-0 flex-1' : 'hidden'}>
          <TeamWaInbox me={me} meName={meName} initialId={initialTab === 'team' ? initialId : null} />
        </div>
      )}
      {tab === 'canned' && (
        <div className="flex min-h-0 flex-1 flex-col bg-surface-secondary">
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
