'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Dialog } from '@/components/admin/kit/dialog'
import { btnPrimary, btnGhost } from '@/components/admin/kit/core'
import { badgeCls } from '@/components/admin/kit/tones'
import { CONTROLLER_AREAS, effectiveScopes, hasControllerScope, isCustomScopes, presetScopes, sameScopes, type ControllerRole, type ControllerScope } from '@/lib/controller-auth/roles'
import { roleName } from './team-text'

export interface ScopeMember {
  email: string
  role: ControllerRole
  scopes: ControllerScope[] | null
  /** The role's edited preset; null/absent = the built-in one. */
  preset?: ControllerScope[] | null
}

// i18n-keys: controller.console.areas.*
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
  const t = useTranslations('controller.console')
  const tc = useTranslations('common')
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
      title={t('team.permissions.title')}
      description={t('team.permissions.description', { email: m.email, role: roleName(t, m.role) })}
      footer={
        <>
          <button type="button" className={btnGhost} disabled={busy || !m.scopes} onClick={() => onSave(null)}>
            {t('team.permissions.reset')}
          </button>
          <button type="button" className={btnGhost} onClick={onClose}>
            {tc('actions.cancel')}
          </button>
          <button type="button" className={btnPrimary} disabled={busy || sameScopes(sel, effectiveScopes(m))} onClick={() => onSave(custom ? sel : null)}>
            {t('team.permissions.save')}
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="flex items-center gap-2 text-sm text-foreground-muted">
          <span>{t('team.permissions.startsFrom', { role: roleName(t, m.role) })}</span>
          {custom && (
            <span data-testid="custom-badge" className={badgeCls('muted')}>
              {t('team.custom')}
            </span>
          )}
        </div>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-start text-xs text-foreground-muted">
              <th className="py-1 pe-2">{t('team.areaColumn')}</th>
              <th className="px-2 py-1">{t('team.permissions.read')}</th>
              <th className="px-2 py-1">{t('team.permissions.write')}</th>
            </tr>
          </thead>
          <tbody>
            {CONTROLLER_AREAS.map(a => (
              <tr key={a} className="border-t border-border-default">
                <td className="py-1.5 pe-2 text-foreground">
                  {t(`areas.${a}`)}
                  {!sameScopes(sel.filter(x => x.startsWith(`${a}:`)), preset.filter(x => x.startsWith(`${a}:`))) && <span className="ms-1 text-xs text-foreground-muted">{t('team.permissions.changed')}</span>}
                </td>
                <td className="px-2 py-1.5">{box(`${a}:read` as ControllerScope, t('team.permissions.areaRead', { area: t(`areas.${a}`) }))}</td>
                <td className="px-2 py-1.5">{box(`${a}:write` as ControllerScope, t('team.permissions.areaWrite', { area: t(`areas.${a}`) }))}</td>
              </tr>
            ))}
            <tr className="border-t border-border-default">
              <td className="py-1.5 pe-2 text-foreground">{t('team.approveCloudAccess')}</td>
              <td className="px-2 py-1.5" />
              <td className="px-2 py-1.5">{box('access:approve', t('team.approveCloudAccess'))}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </Dialog>
  )
}
