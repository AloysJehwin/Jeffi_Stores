'use client'

import { useCallback, useEffect, useId, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import AdminSelect from '@/components/admin/AdminSelect'
import { Card, FormButton, Sk, api, useActionToast } from '@/components/admin/kit'
import Toggle from '@/components/ui/Toggle'
import type { TaskPreferences } from '@/lib/tasks/types'

// The viewer's own task emails and daily digest. Each switch saves on its own.

const EMAILS = ['emailAssign', 'emailMention', 'emailComment', 'emailStatus', 'emailDue'] as const
type Flag = (typeof EMAILS)[number] | 'digest'
type Patch = Partial<Pick<TaskPreferences, Flag | 'digestHour'>>

const HOURS = Array.from({ length: 24 }, (_, h) => ({ value: String(h), label: `${String(h).padStart(2, '0')}:00` }))

function Row({ flag, checked, onChange, children }: { flag: Flag; checked: boolean; onChange: (on: boolean) => void; children?: ReactNode }) {
  const t = useTranslations('admin.tasks')
  // i18n-keys: admin.tasks.settings.notifications.flags.*
  const label = t(`settings.notifications.flags.${flag}.label`)
  return (
    <li className="py-3">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm font-medium text-foreground">{label}</p>
          <p className="text-xs text-foreground-muted">{t(`settings.notifications.flags.${flag}.hint`)}</p>
        </div>
        <Toggle checked={checked} onChange={onChange} ariaLabel={label} />
      </div>
      {children}
    </li>
  )
}

export default function NotificationSettings() {
  const t = useTranslations('admin.tasks')
  const toast = useActionToast()
  const hourId = useId()
  const [prefs, setPrefs] = useState<TaskPreferences | null>(null)
  const [failed, setFailed] = useState(false)

  const load = useCallback(async () => {
    setFailed(false)
    try {
      const { ok, data } = await api<TaskPreferences & { preferences?: TaskPreferences }>('/api/admin/tasks/preferences')
      if (!ok) throw new Error(data.error)
      setPrefs(data.preferences ?? data)
    } catch {
      setFailed(true)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  /** Optimistic; only the keys this save touched go back if it fails. */
  const save = async (patch: Patch) => {
    if (!prefs) return
    const before = Object.fromEntries(Object.keys(patch).map(k => [k, prefs[k as keyof Patch]])) as Patch
    setPrefs(p => (p ? { ...p, ...patch } : p))
    let error = ''
    try {
      const { ok, data } = await api('/api/admin/tasks/preferences', { method: 'PATCH', json: patch })
      if (ok) {
        toast.success(t('settings.notifications.saved'))
        return
      }
      error = data.error ?? ''
    } catch {}
    setPrefs(p => (p ? { ...p, ...before } : p))
    toast.error(error || t('settings.notifications.failed'))
  }

  return (
    <Card title={t('settings.notifications.title')} hint={t('settings.notifications.hint')}>
      {!prefs ? (
        failed ? (
          <div className="flex flex-wrap items-center gap-3 py-2">
            <p className="text-sm text-red-600 dark:text-red-400">{t('settings.notifications.loadFailed')}</p>
            <FormButton type="button" variant="secondary" onClick={() => void load()}>
              {t('settings.retry')}
            </FormButton>
          </div>
        ) : (
          <div className="space-y-4 py-2" aria-busy="true">
            {EMAILS.map(k => (
              <div key={k} className="flex items-center justify-between gap-4">
                <div className="flex-1 space-y-1.5">
                  <Sk className="h-3.5 w-40" />
                  <Sk className="h-3 w-64 max-w-full" />
                </div>
                <Sk className="h-5 w-10 rounded-full" />
              </div>
            ))}
          </div>
        )
      ) : (
        <ul className="divide-y divide-border-default">
          {EMAILS.map(k => (
            <Row key={k} flag={k} checked={prefs[k]} onChange={on => void save({ [k]: on } as Patch)} />
          ))}
          <Row flag="digest" checked={prefs.digest} onChange={on => void save({ digest: on })}>
            <div className="mt-3 w-full sm:w-48">
              <label htmlFor={hourId} className="mb-1.5 block text-xs font-medium text-foreground-secondary">
                {t('settings.notifications.digestHour')}
              </label>
              <AdminSelect
                id={hourId}
                ariaLabel={t('settings.notifications.digestHour')}
                value={String(prefs.digestHour)}
                disabled={!prefs.digest}
                onChange={v => Number(v) !== prefs.digestHour && void save({ digestHour: Number(v) })}
                options={HOURS}
              />
            </div>
          </Row>
        </ul>
      )}
    </Card>
  )
}
