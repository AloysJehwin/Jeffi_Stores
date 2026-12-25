'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { createFormatters } from '@jeffi/i18n'
import { Check, Lock, Pencil, RotateCcw, X } from 'lucide-react'
import IconButton from '@/components/ui/IconButton'
import { Badge } from '@/components/admin/kit/core'
import { SegmentedControl, type SegmentedOption } from '@/components/admin/kit/segmented'
import { useActionToast } from '@/components/admin/kit/toast'
import { CONTROLLER_AREAS, normalizeScopes, sameScopes, type ControllerArea, type ControllerRole, type ControllerScope } from '@/lib/controller-auth/roles'
import type { RoleView, RolesOverview } from '@controller/lib/team-access/roles'
import { roleName } from './team-text'

// The role matrix (area x role). Administrators edit a role in place: the pencil at the top of its column turns its
// cells into None / Read / Write switches; save or cancel from the same corner. Everyone else sees it read-only.

type Level = 'none' | 'read' | 'write'
const RANK: Record<Level, number> = { none: 0, read: 1, write: 2 }

const levelOf = (scopes: readonly string[], a: ControllerArea): Level => (scopes.includes(`${a}:write`) ? 'write' : scopes.includes(`${a}:read`) ? 'read' : 'none')

function withLevel(scopes: readonly ControllerScope[], a: ControllerArea, l: Level): ControllerScope[] {
  const rest = scopes.filter(s => !s.startsWith(`${a}:`))
  const add = l === 'write' ? [`${a}:read`, `${a}:write`] : l === 'read' ? [`${a}:read`] : []
  return normalizeScopes([...rest, ...add]) ?? []
}

const cellCls = (l: Level | 'yes' | 'no') => (l === 'write' || l === 'yes' ? 'text-foreground font-medium' : l === 'read' ? 'text-foreground-muted' : 'text-foreground-muted opacity-60')
// The area column stays put while a role further right is edited.
const STICKY = 'sticky start-0 z-10 bg-surface-elevated px-3 py-2'
const DAY: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }

// i18n-keys: controller.console.areas.*
// i18n-keys: controller.console.roleDescriptions.*
export default function RolesMatrix({ initial }: { initial: RolesOverview }) {
  const t = useTranslations('controller.console')
  const tc = useTranslations('common')
  const f = createFormatters(useLocale())
  const [data, setData] = useState(initial)
  const [editing, setEditing] = useState<ControllerRole | null>(null)
  const [draft, setDraft] = useState<ControllerScope[]>([])
  const [busy, setBusy] = useState(false)
  const toast = useActionToast()
  const router = useRouter()

  const TEXT: Record<Level, string> = { none: '—', read: t('team.roleMatrix.read'), write: t('team.roleMatrix.readWrite') }
  const LEVELS: SegmentedOption<Level>[] = [
    { value: 'none', label: '—', title: t('team.roleMatrix.noAccess') },
    { value: 'read', label: t('team.roleMatrix.read') },
    { value: 'write', label: t('team.roleMatrix.write'), title: t('team.roleMatrix.readWrite') },
  ]
  const APPROVE: SegmentedOption<'no' | 'yes'>[] = [
    { value: 'no', label: t('team.roleMatrix.no') },
    { value: 'yes', label: t('team.roleMatrix.yes') },
  ]
  const nameOf = (r: RoleView) => roleName(t, r.role, r.label)

  const start = (r: RoleView) => {
    setEditing(r.role)
    setDraft([...r.scopes])
  }
  const cancel = () => setEditing(null)

  async function save(r: RoleView) {
    setBusy(true)
    const res = await fetch(`/api/controller/team/roles/${r.role}`, {
      method: 'PATCH',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scopes: sameScopes(draft, r.builtIn) ? null : draft }),
    }).catch(() => null)
    const d = res ? await res.json().catch(() => ({})) : {}
    setBusy(false)
    if (!res?.ok) return toast.error(d.error || t('team.roleMatrix.saveFailed'))
    setData(d)
    setEditing(null)
    toast.success(t('team.roleMatrix.saved', { role: nameOf(r) }))
    // The member's own role may have changed: the sidebar follows.
    router.refresh()
  }

  const changes = (r: RoleView) => draft.filter(s => !r.scopes.includes(s)).length + r.scopes.filter(s => !draft.includes(s)).length

  return (
    <div className="space-y-3">
      <p className="text-sm text-foreground-muted">
        {t('team.roleMatrix.ranking')}{' '}
        {data.canEdit ? t('team.roleMatrix.editHint') : t('team.roleMatrix.readOnlyHint')}
      </p>
      <div className="overflow-x-auto rounded-xl border border-border-default bg-surface-elevated">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border-default text-start align-top">
              <th className={`${STICKY} text-xs font-medium text-foreground-muted`}>{t('team.areaColumn')}</th>
              {data.roles.map(r => {
                const on = editing === r.role
                return (
                  <th key={r.role} data-testid={`role-${r.role}`} className={`px-3 py-2 ${on ? 'min-w-[11rem] bg-surface-secondary' : 'min-w-[9rem]'}`}>
                    <div className="flex items-start justify-between gap-1">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 font-semibold text-foreground">
                          {nameOf(r)}
                          {r.edited && <Badge tone="blue">{t('team.roleMatrix.edited')}</Badge>}
                        </div>
                        <div className="mt-0.5 text-xs font-normal text-foreground-muted">{t.has(`roleDescriptions.${r.role}`) ? t(`roleDescriptions.${r.role}`) : r.description}</div>
                        <div className="mt-0.5 text-xs font-normal text-foreground-muted">
                          {t('team.roleMatrix.memberCount', { count: r.members })}
                          {r.updatedAt && ` · ${r.updatedBy ? t('team.roleMatrix.editedOnBy', { date: f.date(r.updatedAt, DAY), by: r.updatedBy }) : t('team.roleMatrix.editedOn', { date: f.date(r.updatedAt, DAY) })}`}
                        </div>
                        {on && <div className="mt-0.5 text-xs font-medium text-accent-500">{changes(r) ? t('team.roleMatrix.unsavedChanges', { count: changes(r) }) : t('team.roleMatrix.noChanges')}</div>}
                      </div>
                      {data.canEdit && (
                        <div className="-me-1.5 -mt-1 flex shrink-0 items-center">
                          {on ? (
                            <>
                              <IconButton icon={Check} size="sm" variant="accent" label={t('team.roleMatrix.saveRole', { role: nameOf(r) })} busy={busy} disabled={!changes(r)} onClick={() => save(r)} />
                              <IconButton icon={RotateCcw} size="sm" label={t('team.roleMatrix.useBuiltIn')} disabled={busy || sameScopes(draft, r.builtIn)} onClick={() => setDraft([...r.builtIn])} />
                              <IconButton icon={X} size="sm" label={tc('actions.cancel')} disabled={busy} onClick={cancel} />
                            </>
                          ) : (
                            <IconButton icon={Pencil} size="sm" label={t('team.roleMatrix.editRole', { role: nameOf(r) })} disabled={!!editing} onClick={() => start(r)} />
                          )}
                        </div>
                      )}
                    </div>
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {CONTROLLER_AREAS.map(a => (
              <tr key={a} className="border-t border-border-default">
                <td className={`${STICKY} font-medium text-foreground`}>{t(`areas.${a}`)}</td>
                {data.roles.map(r => {
                  if (editing !== r.role) {
                    const v = levelOf(r.scopes, a)
                    return (
                      <td key={r.role} data-testid={`cell-${a}-${r.role}`} className={`px-3 py-2 ${cellCls(v)}`}>
                        {TEXT[v]}
                      </td>
                    )
                  }
                  const floor = levelOf(r.locked, a)
                  const v = levelOf(draft, a)
                  const changed = v !== levelOf(r.scopes, a)
                  return (
                    <td key={r.role} data-testid={`cell-${a}-${r.role}`} className={`bg-surface-secondary px-3 py-1.5 ${changed ? 'border-s-2 border-accent-500' : ''}`}>
                      {floor === 'write' ? (
                        <span className="inline-flex items-center gap-1 text-foreground font-medium" title={t('team.roleMatrix.alwaysOn')}>
                          <Lock className="h-3.5 w-3.5 text-foreground-muted" aria-hidden />
                          {TEXT.write}
                        </span>
                      ) : (
                        <SegmentedControl
                          ariaLabel={t('team.roleMatrix.areaForRole', { area: t(`areas.${a}`), role: nameOf(r) })}
                          options={LEVELS.filter(o => RANK[o.value] >= RANK[floor])}
                          value={v}
                          onChange={l => setDraft(cur => withLevel(cur, a, l))}
                        />
                      )}
                    </td>
                  )
                })}
              </tr>
            ))}
            <tr className="border-t border-border-default">
              <td className={`${STICKY} font-medium text-foreground`}>{t('team.approveCloudAccess')}</td>
              {data.roles.map(r => {
                if (editing !== r.role) {
                  const v = r.scopes.includes('access:approve') ? 'yes' : 'no'
                  return (
                    <td key={r.role} data-testid={`cell-approve-${r.role}`} className={`px-3 py-2 ${cellCls(v)}`}>
                      {v === 'yes' ? t('team.roleMatrix.yes') : '—'}
                    </td>
                  )
                }
                const v = draft.includes('access:approve') ? 'yes' : 'no'
                const changed = draft.includes('access:approve') !== r.scopes.includes('access:approve')
                return (
                  <td key={r.role} data-testid={`cell-approve-${r.role}`} className={`bg-surface-secondary px-3 py-1.5 ${changed ? 'border-s-2 border-accent-500' : ''}`}>
                    <SegmentedControl
                      ariaLabel={t('team.roleMatrix.approveForRole', { role: nameOf(r) })}
                      options={APPROVE}
                      value={v}
                      onChange={x => setDraft(cur => (normalizeScopes(x === 'yes' ? [...cur, 'access:approve'] : cur.filter(s => s !== 'access:approve')) ?? []))}
                    />
                  </td>
                )
              })}
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  )
}
