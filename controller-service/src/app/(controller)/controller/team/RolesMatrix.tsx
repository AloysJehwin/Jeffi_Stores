'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Check, Lock, Pencil, RotateCcw, X } from 'lucide-react'
import IconButton from '@/components/ui/IconButton'
import { Badge } from '@/components/admin/kit/core'
import { SegmentedControl, type SegmentedOption } from '@/components/admin/kit/segmented'
import { useActionToast } from '@/components/admin/kit/toast'
import { AREA_LABELS, CONTROLLER_AREAS, normalizeScopes, sameScopes, type ControllerArea, type ControllerRole, type ControllerScope } from '@/lib/controller-auth/roles'
import type { RoleView, RolesOverview } from '@controller/lib/team-access/roles'

// The role matrix (area x role). Administrators edit a role in place: the pencil at the top of its column turns its
// cells into None / Read / Write switches; save or cancel from the same corner. Everyone else sees it read-only.

type Level = 'none' | 'read' | 'write'
const RANK: Record<Level, number> = { none: 0, read: 1, write: 2 }
const TEXT: Record<Level, string> = { none: '—', read: 'Read', write: 'Read & write' }
const LEVELS: SegmentedOption<Level>[] = [
  { value: 'none', label: '—', title: 'No access' },
  { value: 'read', label: 'Read' },
  { value: 'write', label: 'Write', title: 'Read & write' },
]
const APPROVE: SegmentedOption<'no' | 'yes'>[] = [
  { value: 'no', label: 'No' },
  { value: 'yes', label: 'Yes' },
]

const levelOf = (scopes: readonly string[], a: ControllerArea): Level => (scopes.includes(`${a}:write`) ? 'write' : scopes.includes(`${a}:read`) ? 'read' : 'none')

function withLevel(scopes: readonly ControllerScope[], a: ControllerArea, l: Level): ControllerScope[] {
  const rest = scopes.filter(s => !s.startsWith(`${a}:`))
  const add = l === 'write' ? [`${a}:read`, `${a}:write`] : l === 'read' ? [`${a}:read`] : []
  return normalizeScopes([...rest, ...add]) ?? []
}

const cellCls = (l: Level | 'yes' | 'no') => (l === 'write' || l === 'yes' ? 'text-foreground font-medium' : l === 'read' ? 'text-foreground-muted' : 'text-foreground-muted opacity-60')
// The area column stays put while a role further right is edited.
const STICKY = 'sticky left-0 z-10 bg-surface-elevated px-3 py-2'
const day = (v: string) => new Date(v).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })

export default function RolesMatrix({ initial }: { initial: RolesOverview }) {
  const [data, setData] = useState(initial)
  const [editing, setEditing] = useState<ControllerRole | null>(null)
  const [draft, setDraft] = useState<ControllerScope[]>([])
  const [busy, setBusy] = useState(false)
  const toast = useActionToast()
  const router = useRouter()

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
    if (!res?.ok) return toast.error(d.error || 'Could not save the role.')
    setData(d)
    setEditing(null)
    toast.success(`${r.label} role saved.`)
    // The member's own role may have changed: the sidebar follows.
    router.refresh()
  }

  const changes = (r: RoleView) => draft.filter(s => !r.scopes.includes(s)).length + r.scopes.filter(s => !draft.includes(s)).length

  return (
    <div className="space-y-3">
      <p className="text-sm text-foreground-muted">
        Roles rank administrator &gt; manager &gt; developer / finance / support &gt; viewer. Higher roles manage lower ones. Bootstrap owners (CONTROLLER_OWNER_EMAILS) cannot be removed or demoted.{' '}
        {data.canEdit
          ? 'Edit a role with the pencil at the top of its column. Members without their own permissions follow the change at once; members with custom permissions keep theirs. The administrator role always keeps Team & access.'
          : 'Only administrators can edit roles.'}
      </p>
      <div className="overflow-x-auto rounded-xl border border-border-default bg-surface-elevated">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border-default text-left align-top">
              <th className={`${STICKY} text-xs font-medium text-foreground-muted`}>Area</th>
              {data.roles.map(r => {
                const on = editing === r.role
                return (
                  <th key={r.role} data-testid={`role-${r.role}`} className={`px-3 py-2 ${on ? 'min-w-[11rem] bg-surface-secondary' : 'min-w-[9rem]'}`}>
                    <div className="flex items-start justify-between gap-1">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 font-semibold text-foreground">
                          {r.label}
                          {r.edited && <Badge tone="blue">Edited</Badge>}
                        </div>
                        <div className="mt-0.5 text-xs font-normal text-foreground-muted">{r.description}</div>
                        <div className="mt-0.5 text-xs font-normal text-foreground-muted">
                          {r.members} member{r.members === 1 ? '' : 's'}
                          {r.updatedAt && ` · edited ${day(r.updatedAt)}${r.updatedBy ? ` by ${r.updatedBy}` : ''}`}
                        </div>
                        {on && <div className="mt-0.5 text-xs font-medium text-accent-500">{changes(r) ? `${changes(r)} unsaved change${changes(r) === 1 ? '' : 's'}` : 'No changes yet'}</div>}
                      </div>
                      {data.canEdit && (
                        <div className="-mr-1.5 -mt-1 flex shrink-0 items-center">
                          {on ? (
                            <>
                              <IconButton icon={Check} size="sm" variant="accent" label={`Save ${r.label} role`} busy={busy} disabled={!changes(r)} onClick={() => save(r)} />
                              <IconButton icon={RotateCcw} size="sm" label="Use the built-in scopes" disabled={busy || sameScopes(draft, r.builtIn)} onClick={() => setDraft([...r.builtIn])} />
                              <IconButton icon={X} size="sm" label="Cancel" disabled={busy} onClick={cancel} />
                            </>
                          ) : (
                            <IconButton icon={Pencil} size="sm" label={`Edit ${r.label} role`} disabled={!!editing} onClick={() => start(r)} />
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
                <td className={`${STICKY} font-medium text-foreground`}>{AREA_LABELS[a]}</td>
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
                    <td key={r.role} data-testid={`cell-${a}-${r.role}`} className={`bg-surface-secondary px-3 py-1.5 ${changed ? 'border-l-2 border-accent-500' : ''}`}>
                      {floor === 'write' ? (
                        <span className="inline-flex items-center gap-1 text-foreground font-medium" title="Always on: administrators manage the team and roles.">
                          <Lock className="h-3.5 w-3.5 text-foreground-muted" aria-hidden />
                          {TEXT.write}
                        </span>
                      ) : (
                        <SegmentedControl
                          ariaLabel={`${AREA_LABELS[a]} for ${r.label}`}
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
              <td className={`${STICKY} font-medium text-foreground`}>Approve cloud access</td>
              {data.roles.map(r => {
                if (editing !== r.role) {
                  const v = r.scopes.includes('access:approve') ? 'yes' : 'no'
                  return (
                    <td key={r.role} data-testid={`cell-approve-${r.role}`} className={`px-3 py-2 ${cellCls(v)}`}>
                      {v === 'yes' ? 'Yes' : '—'}
                    </td>
                  )
                }
                const v = draft.includes('access:approve') ? 'yes' : 'no'
                const changed = draft.includes('access:approve') !== r.scopes.includes('access:approve')
                return (
                  <td key={r.role} data-testid={`cell-approve-${r.role}`} className={`bg-surface-secondary px-3 py-1.5 ${changed ? 'border-l-2 border-accent-500' : ''}`}>
                    <SegmentedControl
                      ariaLabel={`Approve cloud access for ${r.label}`}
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
