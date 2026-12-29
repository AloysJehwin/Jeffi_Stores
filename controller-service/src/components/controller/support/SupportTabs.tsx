'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { ArrowLeft } from 'lucide-react'
import { Tabs } from '@/components/admin/kit/core'
import CannedReplies from './CannedReplies'
import IncidentsPanel from './incidents/IncidentsPanel'
import SupportInbox from './SupportInbox'

/** ?tab= values. 'team' was the Team WhatsApp inbox: old links still open the person (?c=) in the one inbox. */
export type SupportTab = 'inbox' | 'incidents' | 'canned' | 'team'
type Shown = 'inbox' | 'incidents' | 'canned'

/**
 * One Support area: the inbox and the incidents it reports into are tabs of it; canned replies open as a full-page
 * panel (?tab=canned) with a way back. ?i= opens an incident, ?c= a person.
 */
export default function SupportTabs({
  me,
  meName,
  initialId,
  initialTab = 'inbox',
  initialIncident = null,
}: {
  me: string | null
  meName: string | null
  initialId?: string | null
  initialTab?: SupportTab
  initialIncident?: string | null
}) {
  const t = useTranslations('controller.console')
  const [tab, setTab] = useState<Shown>(initialTab === 'team' ? 'inbox' : initialTab)
  const [openId, setOpenId] = useState(initialId ?? null)
  // A person opened from an incident remounts the inbox on them.
  const [inboxKey, setInboxKey] = useState(0)
  const [incident, setIncident] = useState<string | null>(initialIncident)

  useEffect(() => {
    if (initialTab !== 'team') return
    const url = new URL(window.location.href)
    url.searchParams.delete('tab')
    window.history.replaceState(null, '', url)
  }, [initialTab])

  // An incident opened from the list is a step of its own: the phone's back gesture returns to the list.
  useEffect(() => {
    const onPop = () => {
      const q = new URLSearchParams(window.location.search)
      const next = q.get('tab')
      setTab(next === 'incidents' || next === 'canned' ? next : 'inbox')
      setIncident(q.get('i'))
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  const show = (next: Shown, params: { c?: string | null; i?: string | null } = {}, push = false) => {
    setTab(next)
    const url = new URL(window.location.href)
    if (next === 'inbox') url.searchParams.delete('tab')
    else url.searchParams.set('tab', next)
    for (const [k, v] of Object.entries(params)) {
      if (v) url.searchParams.set(k, v)
      else url.searchParams.delete(k)
    }
    if (next !== 'incidents') url.searchParams.delete('i')
    if (push) window.history.pushState({ supportIncidentFrom: tab }, '', url)
    else window.history.replaceState(null, '', url)
  }
  const openConversation = (id: string) => {
    setOpenId(id)
    setInboxKey(k => k + 1)
    show('inbox', { c: id })
  }
  const openIncident = (id: string | null, push = !!id) => {
    // Back to the list takes back the step that opening one from the list added.
    if (!id && window.history.state?.supportIncidentFrom === 'incidents') {
      window.history.back()
      return
    }
    setIncident(id)
    show('incidents', { i: id }, push)
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      {tab !== 'canned' && (
        <div className="shrink-0 border-b border-border-default bg-surface-elevated px-3">
          <Tabs<'inbox' | 'incidents'>
            tabs={[
              { id: 'inbox', label: t('support.tabs.inbox') },
              { id: 'incidents', label: t('support.tabs.incidents') },
            ]}
            value={tab}
            onChange={v => (v === 'incidents' ? openIncident(incident, false) : show('inbox'))}
          />
        </div>
      )}
      <div className={tab === 'inbox' ? 'min-h-0 flex-1' : 'hidden'}>
        <SupportInbox key={inboxKey} me={me} meName={meName} initialId={openId} onOpenCanned={() => show('canned')} onOpenIncident={openIncident} />
      </div>
      {tab === 'incidents' && (
        <div className="flex min-h-0 flex-1 flex-col bg-surface-secondary">
          <IncidentsPanel selected={incident} onSelect={openIncident} onOpenConversation={openConversation} />
        </div>
      )}
      {tab === 'canned' && (
        <div className="flex min-h-0 flex-1 flex-col bg-surface-secondary">
          <div className="flex h-14 shrink-0 items-center gap-2 border-b border-border-default bg-surface-elevated px-3">
            <button type="button" onClick={() => show('inbox')} className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg px-2 text-sm text-foreground-secondary hover:bg-surface-secondary max-md:h-control">
              <ArrowLeft className="h-4 w-4" aria-hidden /> {t('support.inboxBack')}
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
