'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { formatNumber } from '@jeffi/i18n'
import { Power, Plus, Settings, Trash2 } from 'lucide-react'
import { ap } from '@/lib/shared/admin-path'
import { badgeCls } from '@/components/admin/kit/tones'
import { useHasScope } from '@/contexts/AdminScopesContext'
import MobileListCard from '@/components/admin/mobile/MobileListCard'
import MobileDetailSheet from '@/components/admin/mobile/MobileDetailSheet'
import MobileActionSheet, { type MobileAction } from '@/components/admin/mobile/MobileActionSheet'
import type { Scenario } from '../ScenariosListClient'

interface Props {
  scenarios: Scenario[]
  busy: string | null
  onToggle: (s: Scenario) => void | Promise<void>
  onRemove: (s: Scenario) => void | Promise<void>
}

export default function ScenariosMobileList({ scenarios, busy, onToggle, onRemove }: Props) {
  const t = useTranslations('admin.customers')
  const router = useRouter()
  const canWrite = useHasScope('campaigns:write')
  const [selected, setSelected] = useState<Scenario | null>(null)
  const [actionsOpen, setActionsOpen] = useState(false)

  function close() {
    setActionsOpen(false)
    setSelected(null)
  }

  function buildActions(s: Scenario): MobileAction[] {
    const actions: MobileAction[] = []
    if (canWrite && s.type === 'custom') {
      actions.push({
        key: 'toggle',
        label: s.enabled ? t('scenarios.list.pause') : t('scenarios.list.activate'),
        icon: <Power className="w-4 h-4" />,
        disabled: busy === s.kind,
        onSelect: () => {
          onToggle(s)
          close()
        },
      })
    }
    if (canWrite) {
      actions.push({
        key: 'new',
        label: t('scenarios.list.newCampaign'),
        icon: <Plus className="w-4 h-4" />,
        onSelect: () => router.push(ap(`/admin/campaigns/new?scenario=${s.kind}`)),
      })
    }
    actions.push({
      key: 'configure',
      label: t('scenarios.list.configure'),
      icon: <Settings className="w-4 h-4" />,
      onSelect: () => router.push(ap(`/admin/campaigns/scenarios/${s.kind}`)),
    })
    if (canWrite && s.type === 'custom' && s.stats.campaigns_count === 0) {
      actions.push({
        key: 'delete',
        label: t('scenarios.list.deleteScenario'),
        icon: <Trash2 className="w-4 h-4" />,
        danger: true,
        disabled: busy === s.kind,
        onSelect: () => {
          onRemove(s)
          close()
        },
      })
    }
    return actions
  }

  return (
    <>
      <div className="space-y-3">
        {scenarios.map(s => (
          <MobileListCard key={s.kind} ariaLabel={t('scenarios.list.open', { name: s.name })} onTap={() => setSelected(s)}>
            <div className="min-w-0 space-y-2">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="min-w-0 text-sm font-semibold text-foreground truncate" title={s.name}>{s.name}</span>
                <span
                  className={s.type === 'custom' ? 'inline-block rounded px-1.5 py-0.5 text-[11px] font-medium bg-purple-500/10 text-purple-700 dark:text-purple-400' : badgeCls('blue')}
                >
                  {s.type === 'custom' ? t('scenarios.list.custom') : t('scenarios.list.builtIn')}
                </span>
                {s.type === 'custom' && (
                  <span className={badgeCls(s.enabled ? 'green' : 'muted')}>
                    {s.enabled ? t('scenarios.active') : t('scenarios.paused')}
                  </span>
                )}
              </div>
              <p className="text-xs text-foreground-muted">
                {t('scenarios.list.campaignCount', { count: s.stats.campaigns_count, n: formatNumber(s.stats.campaigns_count) })}
              </p>
              {s.description && <p className="text-xs text-foreground-muted line-clamp-1" title={s.description}>{s.description}</p>}
            </div>
          </MobileListCard>
        ))}
      </div>

      <MobileDetailSheet
        open={!!selected}
        onClose={() => setSelected(null)}
        title={selected?.name}
        subtitle={selected ? (selected.type === 'custom' ? t('scenarios.list.customScenario') : t('scenarios.list.builtInScenario')) : undefined}
        footer={
          <button
            type="button"
            onClick={() => setActionsOpen(true)}
            className="control-md w-full bg-accent-500 font-semibold text-white hover:bg-accent-600"
          >
            {t('scenarios.list.actions')}
          </button>
        }
      >
        {selected && (
          <div className="px-5 py-4 space-y-3">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="px-1.5 py-0.5 text-[11px] font-mono rounded bg-surface-secondary text-foreground [overflow-wrap:anywhere]">
                {selected.kind}
              </span>
              <span className="inline-block rounded px-1.5 py-0.5 text-[11px] font-medium bg-secondary-100 text-secondary-700 dark:bg-secondary-900/40 dark:text-secondary-300">
                {t('scenarios.list.campaignCount', { count: selected.stats.campaigns_count, n: formatNumber(selected.stats.campaigns_count) })}
              </span>
            </div>
            {selected.description && <p className="text-sm text-foreground-secondary">{selected.description}</p>}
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
