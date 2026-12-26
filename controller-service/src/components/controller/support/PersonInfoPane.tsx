'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import type { PersonDetail } from '@controller/lib/owner-support/inbox-types'
import TeamWaContact from './TeamWaContact'
import TenantInfoPane from './TenantInfoPane'

type Pane = 'store' | 'lead'

/** The person's context: their store (owner conversations) or the lead behind their Team chat; both when they have both. */
export default function PersonInfoPane({ person, onClose }: { person: PersonDetail | null; onClose: () => void }) {
  const t = useTranslations('controller.console')
  const both = !!person?.owner && !!person?.team
  const [pane, setPane] = useState<Pane>('store')
  const lead = !!person?.team && (!person.owner || (both && pane === 'lead'))
  return (
    <div className="flex h-full min-h-0 w-full flex-col">
      {both && (
        <div className="shrink-0 border-b border-border-default bg-surface-secondary px-3 py-1.5">
          <SegmentedControl<Pane>
            ariaLabel={t('teamWa.thread.contactInfo')}
            value={pane}
            onChange={setPane}
            options={[
              { value: 'store', label: t('support.storeInfo') },
              { value: 'lead', label: t('teamWa.contact.title') },
            ]}
          />
        </div>
      )}
      <div className="min-h-0 flex-1">
        {lead ? <TeamWaContact conv={person?.team ?? null} contact={person?.contact ?? null} onClose={onClose} /> : <TenantInfoPane conv={person?.owner ?? null} onClose={onClose} />}
      </div>
    </div>
  )
}
