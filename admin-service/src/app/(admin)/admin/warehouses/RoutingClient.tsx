'use client'

import { useCallback, useEffect, useState } from 'react'
import { ArrowDown, ArrowRight, ArrowUp, Boxes, Plus, RefreshCw, Warehouse, X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { api, Badge, btnPrimary, Card, useActionToast } from '@/components/admin/kit'
import { LoadingLines, LoadingSection, Sk } from '@/components/admin/kit/skeleton'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { ap } from '@/lib/shared/admin-path'
import Link from 'next/link'
import { DEFAULT_ROUTING, type RoutingSettings, type TieBreaker } from '@/lib/warehouses/types'
import type { MismatchRow } from '@/lib/warehouses/routing'
import { btnSm, Switch } from './ui'
import Ltr from '@/components/ui/Ltr'

const RULES: TieBreaker[] = ['stock', 'pincode', 'default']
// i18n-keys: admin.warehouses.routing.strategyMajority, admin.warehouses.routing.strategyMajorityHint, admin.warehouses.routing.strategyDefault, admin.warehouses.routing.strategyDefaultHint
const STRATEGIES: { id: RoutingSettings['strategy']; icon: typeof Boxes; label: string; hint: string }[] = [
  { id: 'majority', icon: Boxes, label: 'routing.strategyMajority', hint: 'routing.strategyMajorityHint' },
  { id: 'default', icon: Warehouse, label: 'routing.strategyDefault', hint: 'routing.strategyDefaultHint' },
]
const iconBtn = 'inline-flex h-control w-control items-center justify-center rounded-md text-foreground-muted hover:bg-surface-secondary hover:text-foreground disabled:opacity-30 disabled:hover:bg-transparent'

/** Auto-assign settings, tie-breaker order, a recompute action and orders to reconcile. */
export default function RoutingClient() {
  const t = useTranslations('admin.warehouses')
  const toast = useActionToast()
  const canWrite = useCanWrite('warehouses:write')
  const [s, setS] = useState<RoutingSettings>(DEFAULT_ROUTING)
  const [loaded, setLoaded] = useState(false)
  const [failed, setFailed] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [mismatches, setMismatches] = useState<MismatchRow[]>([])
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    const r = await api<{ settings: RoutingSettings; mismatches: MismatchRow[] }>('/api/admin/warehouses/routing')
    if (r.ok) { setS(r.data.settings); setMismatches(r.data.mismatches); setLoaded(true); setFailed(false); setDirty(false) }
    else { setFailed(true); toast.error(r.data.error ?? t('loadFailed')) }
  }, [toast, t])
  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const patch = (p: Partial<RoutingSettings>) => { setS(x => ({ ...x, ...p })); setDirty(true) }
  const move = (i: number, d: -1 | 1) => {
    const a = [...s.tieBreakers]
    const j = i + d
    if (j < 0 || j >= a.length) return
    ;[a[i], a[j]] = [a[j], a[i]]
    patch({ tieBreakers: a })
  }
  const toggleRule = (r: TieBreaker) => patch({ tieBreakers: s.tieBreakers.includes(r) ? s.tieBreakers.filter(x => x !== r) : [...s.tieBreakers, r] })

  const save = async () => {
    setBusy(true)
    const r = await api('/api/admin/warehouses/routing', { method: 'PUT', json: s })
    setBusy(false)
    toast.result(r, { success: t('routing.saved') })
    if (r.ok) setDirty(false)
  }
  const recompute = async () => {
    setBusy(true)
    const r = await api<{ recomputed: number }>('/api/admin/warehouses/routing/recompute', { method: 'POST', json: {} })
    setBusy(false)
    toast.result(r, { success: t('routing.recomputed', { count: r.data.recomputed ?? 0 }) })
    if (r.ok) load()
  }
  const assignSuggestedFor = async (id: string) => {
    const r = await api('/api/admin/warehouses/assign', { method: 'POST', json: { orderIds: [id], suggested: true } })
    toast.result(r, { success: t('routing.assigned') })
    if (r.ok) load()
  }

  if (!loaded && failed) return <p className="text-sm text-foreground-muted">{t('loadFailed')}</p>
  if (!loaded)
    return (
      <div className="space-y-4" role="status" aria-busy="true" aria-label={t('loading')}>
        <LoadingSection title={t('routing.title')}>
          <div className="space-y-4">
            <Sk className="h-5 w-56" />
            <Sk className="h-control w-full max-w-sm rounded-lg" />
            <LoadingLines lines={3} />
          </div>
        </LoadingSection>
        <LoadingSection title={t('routing.mismatchTitle')} lines={3} />
      </div>
    )
  const disabled = !canWrite

  return (
    <div className="space-y-4">
      <Card title={t('routing.title')} hint={t('routing.hint')}>
        <div className="divide-y divide-border-default">
          <Switch checked={s.autoAssign} onChange={v => patch({ autoAssign: v })} label={t('routing.autoAssign')} hint={t('routing.autoAssignHint')} disabled={disabled} />
          <div className="py-4">
            <p className="text-sm font-medium text-foreground">{t('routing.strategy')}</p>
            <div role="radiogroup" aria-label={t('routing.strategy')} className="mt-2 grid gap-2 sm:grid-cols-2">
              {STRATEGIES.map(({ id, icon: Icon, label, hint }) => {
                const on = s.strategy === id
                return (
                  <button key={id} type="button" role="radio" aria-checked={on} disabled={disabled} onClick={() => patch({ strategy: id })} className={`flex items-start gap-3 rounded-xl border p-3 text-start transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${on ? 'border-accent-500 bg-accent-500/5 ring-1 ring-accent-500' : 'border-border-default bg-surface hover:bg-surface-secondary'}`}>
                    <span className={`mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${on ? 'bg-accent-500 text-white' : 'bg-surface-secondary text-foreground-muted'}`}>
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-medium text-foreground">{t(label)}</span>
                      <span className="mt-0.5 block text-xs text-foreground-muted">{t(hint)}</span>
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
          {s.strategy === 'majority' && (
            <div className="py-4">
              <p className="text-sm font-medium text-foreground">{t('routing.tieBreakers')}</p>
              <ol className="mt-2 space-y-1.5">
                {s.tieBreakers.map((r, i) => (
                  <li key={r} className="flex items-center gap-3 rounded-lg border border-border-default bg-surface px-3 py-2">
                    <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-surface-secondary text-xs font-semibold tabular-nums text-foreground-secondary">{i + 1}</span>
                    <span className="min-w-0 flex-1 text-sm text-foreground">{t(`routing.rule.${r}`)}</span>
                    {canWrite && (
                      <span className="flex items-center gap-1">
                        <button type="button" className={iconBtn} onClick={() => move(i, -1)} disabled={i === 0} aria-label={t('routing.moveUp', { rule: t(`routing.rule.${r}`) })} title={t('routing.up')}><ArrowUp className="h-4 w-4" /></button>
                        <button type="button" className={iconBtn} onClick={() => move(i, 1)} disabled={i === s.tieBreakers.length - 1} aria-label={t('routing.moveDown', { rule: t(`routing.rule.${r}`) })} title={t('routing.down')}><ArrowDown className="h-4 w-4" /></button>
                        <button type="button" className={iconBtn} onClick={() => toggleRule(r)} aria-label={t('routing.removeRuleNamed', { rule: t(`routing.rule.${r}`) })} title={t('routing.removeRule')}><X className="h-4 w-4" /></button>
                      </span>
                    )}
                  </li>
                ))}
              </ol>
              {canWrite && RULES.some(r => !s.tieBreakers.includes(r)) && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {RULES.filter(r => !s.tieBreakers.includes(r)).map(r => (
                    <button key={r} type="button" onClick={() => toggleRule(r)} className="inline-flex h-control items-center gap-1.5 rounded-full border border-dashed border-border-default px-3 text-xs font-medium text-foreground-secondary hover:border-accent-500 hover:text-accent-600">
                      <Plus className="h-3.5 w-3.5" />
                      {t('routing.addRule', { rule: t(`routing.rule.${r}`) })}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          <Switch checked={s.fallbackToDefault} onChange={v => patch({ fallbackToDefault: v })} label={t('routing.fallback')} hint={t('routing.fallbackHint')} disabled={disabled} />
          <Switch checked={s.allowSplit} onChange={v => patch({ allowSplit: v })} label={t('routing.allowSplit')} hint={t('routing.allowSplitHint')} disabled={disabled} />
        </div>
        {canWrite && (
          <div className="-mx-4 -mb-4 mt-2 flex flex-wrap items-center justify-between gap-2 rounded-b-xl border-t border-border-default bg-surface-secondary/50 px-4 py-3 sm:-mx-5 sm:-mb-5 sm:px-5">
            <span className="text-xs text-foreground-muted">{dirty ? t('routing.unsaved') : t('routing.upToDate')}</span>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={btnSm} onClick={recompute} disabled={busy}><RefreshCw className="h-4 w-4" />{t('routing.recompute')}</button>
              <button type="button" className={btnPrimary} onClick={save} disabled={busy || !dirty}>{t('routing.save')}</button>
            </div>
          </div>
        )}
      </Card>
      <Card title={t('routing.mismatchTitle')} hint={t('routing.mismatchHint')}>
        {mismatches.length === 0 ? (
          <p className="text-sm text-foreground-muted">{t('routing.noMismatches')}</p>
        ) : (
          <ul className="divide-y divide-border-default">
            {mismatches.map(m => (
              <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <Link href={ap(`/admin/orders/${m.id}/view`)} className="font-mono text-accent-500 hover:underline"><Ltr>#{m.order_number}</Ltr></Link>
                  <Badge tone={m.assigned_code ? 'muted' : 'amber'}>{m.assigned_code ?? t('routing.unassigned')}</Badge>
                  <ArrowRight aria-label={t('routing.suggestedArrow')} className="h-3.5 w-3.5 text-foreground-muted" />
                  <Badge tone="blue">{m.suggested_code}</Badge>
                  <span className="text-xs text-foreground-muted">{t('routing.lines', { count: m.suggested_warehouse_lines ?? 0, total: m.routable_lines ?? 0 })}</span>
                </div>
                {canWrite && <button type="button" className={btnSm} onClick={() => assignSuggestedFor(m.id)}>{t('routing.useSuggested')}</button>}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  )
}
