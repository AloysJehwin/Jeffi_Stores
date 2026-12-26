'use client'

import { useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Send } from 'lucide-react'
import { SegmentedPills } from '@/components/admin/dashboard'
import { FormButton } from '@/components/admin/kit'
import { ExportButton } from '@/components/admin/export/ExportButton'
import { useHasScope } from '@/contexts/AdminScopesContext'
import { AudienceDialog, type Mailing } from './Audience'
import { BoardCard, EmptyNote, PersonRow, SERIES, ScorePill, useAgo, useBoardFormats } from './ui'
import type { CrmSnapshot } from './data'

type Tab = 'slipping' | 'lapsed' | 'critical' | 'falling'
const TABS: Tab[] = ['slipping', 'lapsed', 'critical', 'falling']
const SHOWN = 6

interface Person {
  id: string
  name: string
  detail: string
  right: ReactNode
}

/** Customers worth a win-back message, in four lenses, each one click from the mailer. */
export default function Watchlist({ snapshot }: { snapshot: CrmSnapshot }) {
  const { inrShort, num } = useBoardFormats()
  const t = useTranslations('admin.customers')
  const ago = useAgo()
  const canMail = useHasScope('mailer:write')
  const [picked, setPicked] = useState<Tab | null>(null)
  const [open, setOpen] = useState(false)
  const quiet = (c: { lastOrderAt: string | null; ltv: number }) => ({
    detail: t('crmBoard.watch.lastOrder', { ago: ago(c.lastOrderAt) }),
    right: <span className="font-semibold text-foreground">{inrShort(c.ltv)}</span>,
  })
  const lists: Record<Tab, Person[]> = {
    slipping: snapshot.crossingAtRisk.map(c => ({ id: c.id, name: c.name, ...quiet(c) })),
    lapsed: snapshot.crossingDormant.map(c => ({ id: c.id, name: c.name, ...quiet(c) })),
    critical: snapshot.health.topChurnRisks.map(c => ({
      id: c.id,
      name: c.name,
      detail: t('crmBoard.watch.quietFor', { n: c.daysSinceLastOrder ?? '-', ltv: inrShort(c.ltv) }),
      right: <ScorePill score={c.score} />,
    })),
    falling: snapshot.health.biggestDrops.map(c => ({
      id: c.id,
      name: c.name,
      detail: t('crmBoard.watch.scoreNow', { score: c.score ?? '-' }),
      right: <span className="font-semibold" style={{ color: SERIES.bad }}>{num(c.delta)}</span>,
    })),
  }
  // English labels are saved as the message title, as the mailer expects.
  const mailing: Record<Tab, Mailing> = {
    // i18n-ignore saved as the message title
    slipping: { segmentKey: 'at_risk', label: 'At Risk', name: t('crm.audience.atRisk'), count: lists.slipping.length },
    // i18n-ignore saved as the message title
    lapsed: { segmentKey: 'dormant', label: 'Dormant', name: t('crm.audience.dormant'), count: lists.lapsed.length },
    // i18n-ignore saved as the message title
    critical: { segmentKey: 'at_risk', label: 'Churn Risk', name: t('crm.audience.churnRisk'), count: lists.critical.length },
    // i18n-ignore saved as the message title
    falling: { segmentKey: 'at_risk', label: 'Biggest Drops', name: t('crm.audience.biggestDrops'), count: lists.falling.length },
  }
  // Until one is picked, open on the first lens with anyone in it.
  const tab = picked ?? TABS.find(x => lists[x].length > 0) ?? 'slipping'
  const rows = lists[tab]
  // i18n-keys: admin.customers.crmBoard.watch.tab.*
  const tabName = (x: Tab) => t(`crmBoard.watch.tab.${x}`)
  // i18n-keys: admin.customers.crmBoard.watch.empty.*
  const empty = t(`crmBoard.watch.empty.${tab}`)
  return (
    <BoardCard title={t('crmBoard.watch.title')} hint={t('crmBoard.watch.hint')} now action={<ExportButton exportKey="crm.watchlist" />} className="h-full">
      <SegmentedPills
        size="sm"
        ariaLabel={t('crmBoard.watch.title')}
        options={TABS.map(x => ({ value: x, label: `${tabName(x)} ${lists[x].length}` }))}
        value={tab}
        onChange={setPicked}
        className="max-w-full overflow-x-auto"
      />
      <div className="mt-2 flex-1">
        {rows.length === 0 ? <EmptyNote>{empty}</EmptyNote> : rows.slice(0, SHOWN).map(r => <PersonRow key={r.id} {...r} />)}
      </div>
      {rows.length > 0 && (
        <div className="mt-2 flex items-center justify-between gap-2 border-t border-border-default pt-3">
          <span className="text-[11px] text-foreground-muted">{rows.length > SHOWN ? t('crm.common.ofCount', { n: SHOWN, total: rows.length }) : t('crm.common.customerCount', { n: rows.length })}</span>
          <FormButton type="button" variant={canMail ? 'primary' : 'secondary'} icon={canMail ? Send : undefined} onClick={() => setOpen(true)}>
            {canMail ? t('crmBoard.watch.message') : t('crmBoard.watch.seeAll')}
          </FormButton>
        </div>
      )}
      {open && (
        <AudienceDialog title={tabName(tab)} description={t('crm.segments.description', { n: rows.length })} mailing={mailing[tab]} onClose={() => setOpen(false)}>
          <div className="flex-1 overflow-y-auto px-6 py-3">
            {rows.map(r => (
              <PersonRow key={r.id} {...r} />
            ))}
          </div>
        </AudienceDialog>
      )}
    </BoardCard>
  )
}
