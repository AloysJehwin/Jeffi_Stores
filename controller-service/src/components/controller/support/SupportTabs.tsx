'use client'

import { useState } from 'react'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import OwnerInbox from './OwnerInbox'
import CannedReplies from './CannedReplies'

type Tab = 'inbox' | 'canned'

export default function SupportTabs({ me, meName, initialId, initialTab = 'inbox' }: { me: string | null; meName: string | null; initialId?: string | null; initialTab?: Tab }) {
  const [tab, setTab] = useState<Tab>(initialTab)
  const pick = (t: Tab) => {
    setTab(t)
    const url = new URL(window.location.href)
    if (t === 'inbox') url.searchParams.delete('tab')
    else url.searchParams.set('tab', t)
    window.history.replaceState(null, '', url)
  }
  return (
    <div className="space-y-4">
      <SegmentedControl<Tab>
        ariaLabel="Support sections"
        value={tab}
        onChange={pick}
        options={[
          { value: 'inbox', label: 'Inbox' },
          { value: 'canned', label: 'Canned replies' },
        ]}
      />
      {tab === 'inbox' ? <OwnerInbox me={me} meName={meName} initialId={initialId} /> : <CannedReplies />}
    </div>
  )
}
