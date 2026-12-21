'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { SegmentedControl } from '@/components/admin/kit'
import CommentsTab from './CommentsTab'
import HistoryTab from './HistoryTab'
import type { IssueControl } from './use-issue'
import WorklogTab from './WorklogTab'

// Comments | History | Work log; each tab loads when first shown.

type Tab = 'comments' | 'history' | 'worklog'

export default function ActivityTabs({ ctl }: { ctl: IssueControl }) {
  const t = useTranslations('admin.tasks')
  const [tab, setTab] = useState<Tab>('comments')
  return (
    <section aria-label={t('issue.activity.title')}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-foreground">{t('issue.activity.title')}</h3>
        <SegmentedControl<Tab>
          ariaLabel={t('issue.activity.title')}
          value={tab}
          onChange={setTab}
          options={[
            { value: 'comments', label: t('issue.activity.comments', { count: ctl.issue.commentCount }) },
            { value: 'history', label: t('issue.activity.history') },
            { value: 'worklog', label: t('issue.activity.worklog') },
          ]}
        />
      </div>
      {tab === 'comments' && <CommentsTab ctl={ctl} />}
      {tab === 'history' && <HistoryTab ctl={ctl} />}
      {tab === 'worklog' && <WorklogTab ctl={ctl} />}
    </section>
  )
}
