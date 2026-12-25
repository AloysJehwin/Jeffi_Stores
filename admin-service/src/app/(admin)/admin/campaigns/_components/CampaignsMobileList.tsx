'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { formatNumber } from '@jeffi/i18n'
import { Power, Play, Eye } from 'lucide-react'
import { ap } from '@/lib/shared/admin-path'
import { badgeCls } from '@/components/admin/kit/tones'
import { useHasScope } from '@/contexts/AdminScopesContext'
import MobileListCard from '@/components/admin/mobile/MobileListCard'
import MobileDetailSheet from '@/components/admin/mobile/MobileDetailSheet'
import MobileActionSheet, { type MobileAction } from '@/components/admin/mobile/MobileActionSheet'
import { useMessagingChannels } from '@/hooks/useStoreFlags'
import { type CampaignRow, getChannels, ChannelChip, rate } from './campaign-presentation'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { LabelRow, sizeOf, useOwnCard } from '@/components/admin/kit/own-card'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'

const num = (n: number | string) => formatNumber(Number(n))

function StatTile({
  label,
  value,
  sub,
  accent,
}: {
  label: string
  value: string
  sub?: string
  accent?: 'green' | 'red'
}) {
  const { look, attrs, valueStyle, note, icon } = useOwnCard()
  if (look?.hideSub) sub = undefined
  const valueColor =
    accent === 'green' ? 'text-green-600 dark:text-green-400' : accent === 'red' ? 'text-red-500' : 'text-foreground'
  const cls = 'rounded-lg border border-border-default bg-surface p-3'
  const body = (
    <>
      <LabelRow icon={icon}>
        <p className="text-[10px] uppercase tracking-wide text-foreground-muted">
          {label}
          {note}
        </p>
      </LabelRow>
      <p className={`${sizeOf(look, ['text-base', 'text-lg', 'text-xl'])} font-bold tabular-nums ${valueColor}`} style={valueStyle}>{value}</p>
      {sub && <p className="text-[10px] text-foreground-muted">{sub}</p>}
      {look?.after}
    </>
  )
  return look?.href ? (
    <Link {...attrs} href={look.href} className={`block ${cls}`}>
      {body}
    </Link>
  ) : (
    <div {...attrs} className={cls}>
      {body}
    </div>
  )
}

interface Props {
  campaigns: CampaignRow[]
  busy: string | null
  onToggle: (c: CampaignRow) => void
  onRunNow: (c: CampaignRow) => void
}

export default function CampaignsMobileList({ campaigns, busy, onToggle, onRunNow }: Props) {
  const t = useTranslations('admin.customers')
  const sf = useStoreFormatters()
  const india = useStoreIsIndia()
  const lastRun = (at: string | null) =>
    at ? sf.date(at, { dateStyle: 'medium', timeStyle: 'short' }) : t('campaigns.never')
  const canWrite = useHasScope('campaigns:write')
  const msg = useMessagingChannels()
  const [selected, setSelected] = useState<CampaignRow | null>(null)
  const [actionsOpen, setActionsOpen] = useState(false)

  function buildActions(c: CampaignRow): MobileAction[] {
    if (!canWrite) return []
    return [
      {
        key: 'toggle',
        label: c.enabled ? t('campaigns.actions.pause') : t('campaigns.actions.activate'),
        icon: <Power className="w-4 h-4" />,
        disabled: busy === c.kind,
        onSelect: () => {
          onToggle(c)
          setActionsOpen(false)
          setSelected(null)
        },
      },
      {
        key: 'run',
        label: t('campaigns.actions.runNow'),
        icon: <Play className="w-4 h-4" />,
        disabled: busy === c.kind || !c.enabled,
        onSelect: () => {
          onRunNow(c)
          setActionsOpen(false)
          setSelected(null)
        },
      },
    ]
  }

  return (
    <>
      <div className="space-y-3">
        {campaigns.map(c => (
          <MobileListCard key={c.kind} ariaLabel={t('campaigns.list.openRow', { name: c.name })} onTap={() => setSelected(c)}>
            <div className="min-w-0 space-y-2">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="min-w-0 text-sm font-semibold text-foreground truncate" title={c.name}>{c.name}</span>
                <span className={badgeCls(c.enabled ? 'green' : 'muted')}>
                  {c.enabled ? t('campaigns.status.active') : t('campaigns.status.paused')}
                </span>
                {c.draft_fields != null && (
                  <span className={badgeCls('amber')}>
                    {t('campaigns.draftPending')}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5 flex-wrap">
                {getChannels(c.kind, c.parameters, c.scenario_kind, msg).map(ch => (
                  <ChannelChip key={ch} channel={ch} />
                ))}
                {c.discount_percent > 0 && (
                  <span className={badgeCls('amber')}>
                    {t('campaigns.percentOff', { percent: c.discount_percent })}
                  </span>
                )}
              </div>
              {c.description && <p className="text-xs text-foreground-muted line-clamp-1" title={c.description}>{c.description}</p>}
            </div>
          </MobileListCard>
        ))}
      </div>

      <MobileDetailSheet
        open={!!selected}
        onClose={() => setSelected(null)}
        title={selected?.name}
        subtitle={selected ? (selected.enabled ? t('campaigns.status.active') : t('campaigns.status.paused')) : undefined}
        footer={
          <div className="flex gap-2">
            {canWrite && (
              <button
                type="button"
                onClick={() => setActionsOpen(true)}
                className="control-md flex-1 bg-accent-500 font-semibold text-white hover:bg-accent-600"
              >
                {t('campaigns.list.actions')}
              </button>
            )}
            {selected && (
              <Link
                href={ap(`/admin/campaigns/${selected.kind}/view`)}
                className="control-md flex-1 border border-border-default bg-surface-elevated font-semibold text-foreground hover:bg-surface-secondary"
              >
                <Eye className="w-4 h-4" /> {t('campaigns.actions.view')}
              </Link>
            )}
          </div>
        }
      >
        {selected && (
          <div className="px-5 py-4 space-y-4">
            <div className="flex items-center gap-1.5 flex-wrap">
              {getChannels(selected.kind, selected.parameters, selected.scenario_kind, msg).map(ch => (
                <ChannelChip key={ch} channel={ch} />
              ))}
              {selected.discount_percent > 0 && (
                <span className={badgeCls('amber')}>
                  {t('campaigns.percentOff', { percent: selected.discount_percent })}
                </span>
              )}
            </div>

            {selected.description && <p className="text-sm text-foreground-secondary">{selected.description}</p>}

            <p className="text-xs text-foreground-muted">
              {t('campaigns.delayAndLastRun', { hours: selected.delay_hours, when: lastRun(selected.last_run_at) })}
            </p>

            <WidgetArea area="campaigns.mobile.stats" className="grid grid-cols-2 gap-3">
              <StatTile label={t('campaigns.stats.sent')} value={num(selected.total_sent)} />
              <StatTile
                label={t('campaigns.stats.opened')}
                value={num(selected.total_opened)}
                sub={rate(Number(selected.total_opened), Number(selected.total_sent))}
              />
              <StatTile
                label={t('campaigns.stats.clicked')}
                value={num(selected.total_clicked)}
                sub={rate(Number(selected.total_clicked), Number(selected.total_sent))}
              />
              <StatTile
                label={t('campaigns.stats.converted')}
                value={num(selected.total_converted)}
                sub={rate(Number(selected.total_converted), Number(selected.total_sent))}
                accent="green"
              />
              <StatTile
                label={t('campaigns.stats.revenue')}
                value={india ? `₹${formatNumber(Math.round(Number(selected.revenue_attributed)))}` : sf.money(Math.round(Number(selected.revenue_attributed)), { fractionDigits: 0 })}
              />
              <StatTile
                label={t('campaigns.stats.unsub')}
                value={num(selected.total_unsubscribed)}
                sub={rate(Number(selected.total_unsubscribed), Number(selected.total_sent))}
                accent="red"
              />
            </WidgetArea>
          </div>
        )}
      </MobileDetailSheet>

      <MobileActionSheet
        open={actionsOpen && !!selected}
        onClose={() => setActionsOpen(false)}
        title={selected?.name}
        actions={selected ? buildActions(selected) : []}
      />
    </>
  )
}
