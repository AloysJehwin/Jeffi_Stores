'use client'

import { useState } from 'react'
import { Dialog } from '@/components/admin/kit/dialog'
import { btnPrimary, btnGhost } from '@/components/admin/kit/core'
import { AREA_LABELS, CONTROLLER_AREAS, effectiveScopes, hasControllerScope, isCustomScopes, presetScopes, ROLE_LABELS, sameScopes, type ControllerRole, type ControllerScope } from '@/lib/controller-auth/roles'

export interface ScopeMember {
  email: string
  role: ControllerRole
  scopes: ControllerScope[] | null
  /** The role's edited preset; null/absent = the built-in one. */
  preset?: ControllerScope[] | null
}

// One member's scopes: starts from their role's preset, area x Read/Write. Boxes the editor doesn't hold are disabled
// (the API refuses them too). Write implies read.
export default function PermissionsDialog({
  m,
  me,
  busy,
  onClose,
  onSave,
}: {
  m: ScopeMember
  me: { role: ControllerRole; scopes?: ControllerScope[] | null; preset?: ControllerScope[] | null }
  busy: boolean
  onClose: () => void
  onSave: (scopes: ControllerScope[] | null) => void
}) {
  const [sel, setSel] = useState<ControllerScope[]>([...effectiveScopes(m)])
  const preset = presetScopes(m.role, m.preset)
  const custom = isCustomScopes({ role: m.role, scopes: sel, preset: m.preset })
  const can = (s: ControllerScope) => hasControllerScope(me, s)
  const toggle = (s: ControllerScope, on: boolean) =>
    setSel(cur => {
      const next = new Set<ControllerScope>(cur)
      const area = s.split(':')[0]
      if (on) {
        next.add(s)
        if (s.endsWith(':write')) next.add(`${area}:read` as ControllerScope)
      } else {
        next.delete(s)
        if (s.endsWith(':read')) next.delete(`${area}:write` as ControllerScope)
      }
      return [...next]
    })
  const box = (s: ControllerScope, label: string) => (
    <input type="checkbox" aria-label={label} data-testid={`scope-${s}`} checked={sel.includes(s)} disabled={!can(s) || busy} onChange={e => toggle(s, e.target.checked)} />
  )
  return (
    <Dialog
      open
      onClose={onClose}
      title="Permissions"
      description={`${m.email} · ${ROLE_LABELS[m.role]} role`}
      footer={
        <>
          <button type="button" className={btnGhost} disabled={busy || !m.scopes} onClick={() => onSave(null)}>
            Reset to role
          </button>
          <button type="button" className={btnGhost} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={btnPrimary} disabled={busy || sameScopes(sel, effectiveScopes(m))} onClick={() => onSave(custom ? sel : null)}>
            Save permissions
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="flex items-center gap-2 text-sm text-foreground-muted">
          <span>Starts from the {ROLE_LABELS[m.role]} role.</span>
          {custom && (
            <span data-testid="custom-badge" className="rounded-full bg-surface-secondary px-2 py-0.5 text-xs font-medium text-foreground">
              Custom
            </span>
          )}
        </div>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-foreground-muted">
              <th className="py-1 pr-2">Area</th>
              <th className="px-2 py-1">Read</th>
              <th className="px-2 py-1">Write</th>
            </tr>
          </thead>
          <tbody>
            {CONTROLLER_AREAS.map(a => (
              <tr key={a} className="border-t border-border-default">
                <td className="py-1.5 pr-2 text-foreground">
                  {AREA_LABELS[a]}
                  {!sameScopes(sel.filter(x => x.startsWith(`${a}:`)), preset.filter(x => x.startsWith(`${a}:`))) && <span className="ml-1 text-xs text-foreground-muted">(changed)</span>}
                </td>
                <td className="px-2 py-1.5">{box(`${a}:read` as ControllerScope, `${AREA_LABELS[a]} read`)}</td>
                <td className="px-2 py-1.5">{box(`${a}:write` as ControllerScope, `${AREA_LABELS[a]} write`)}</td>
              </tr>
            ))}
            <tr className="border-t border-border-default">
              <td className="py-1.5 pr-2 text-foreground">Approve cloud access</td>
              <td className="px-2 py-1.5" />
              <td className="px-2 py-1.5">{box('access:approve', 'Approve cloud access')}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </Dialog>
  )
}
