'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import Toggle from '@/components/ui/Toggle'
import AdminSelect from '@/components/admin/AdminSelect'
import { Banner, Card, FormButton, FormField, SegmentedControl, when } from '@/components/admin/kit'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { normalizePolicy, SECOND_FACTORS, STEP_UP_GROUPS, STRONG_FACTORS, type AuthPolicy, type SecondFactor } from '@/lib/auth/factors'

// The admin sign-in policy every store's admin panel follows. Edited in the controller (Team & access › Sign-in
// policy); a store's own Account security only shows it.

// Role and method codes to their names under authPolicy.
// i18n-keys: admin.kit.authPolicy.roles.*
// i18n-keys: admin.kit.authPolicy.factors.*
// i18n-keys: admin.kit.authPolicy.stepUp.*
// i18n-keys: admin.kit.authPolicy.needed.*
const ROLES: { id: string; key: string }[] = [
  { id: 'super_admin', key: 'superAdmin' },
  { id: 'admin', key: 'admin' },
  { id: 'moderator', key: 'moderator' },
]
const FACTOR_KEY: Record<SecondFactor, string> = { passkey: 'passkey', totp: 'totp', phone: 'phone', email_otp: 'emailCode' }

const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter(x => x !== v) : [...list, v])
const same = (a: AuthPolicy, b: AuthPolicy) => JSON.stringify(normalizePolicy(a)) === JSON.stringify(normalizePolicy(b))

/** Methods the rest of the policy depends on, with why: they stay on while that setting does. */
function neededBy(p: AuthPolicy): Partial<Record<SecondFactor, 'twoMethods' | 'passkeyRole'>> {
  const out: Partial<Record<SecondFactor, 'twoMethods' | 'passkeyRole'>> = {}
  if (p.minFactors === 2) out.passkey = out.totp = 'twoMethods'
  else if (p.requirePasskeyRoles.length) out.passkey = 'passkeyRole'
  return out
}

export default function AuthPolicyCard({
  policy,
  updatedAt = null,
  canWrite = true,
  endpoint = '/api/controller/team/sign-in-policy',
  onSaved,
}: {
  policy: AuthPolicy
  updatedAt?: string | null
  canWrite?: boolean
  endpoint?: string
  onSaved?: (policy: AuthPolicy) => void
}) {
  const t = useTranslations('admin.kit')
  const timeZone = useStoreConfig().region?.timeZone
  const [saved, setSaved] = useState<AuthPolicy>(policy)
  const [draft, setDraft] = useState<AuthPolicy>(policy)
  const [changedAt, setChangedAt] = useState<string | null>(updatedAt)
  const [saving, setSaving] = useState(false)
  const [justSaved, setJustSaved] = useState(false)
  const [error, setError] = useState('')

  // Every edit goes through normalizePolicy, so what is shown is what will be enforced (e.g. two methods turns the
  // passkey and authenticator app on).
  const patch = (p: Partial<AuthPolicy>) => {
    setDraft(d => normalizePolicy({ ...d, ...p }))
    setJustSaved(false)
  }

  const needed = neededBy(draft)
  const strongOn = draft.allowedMethods.filter(m => STRONG_FACTORS.includes(m))
  const lastStrong = (m: SecondFactor) => strongOn.length === 1 && strongOn[0] === m
  const dirty = !same(draft, saved)

  async function save() {
    setSaving(true)
    setError('')
    try {
      const res = await fetch(endpoint, {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draft),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error || t('authPolicy.saveFailed'))
      const next = data?.policy ? normalizePolicy(data.policy) : draft
      setSaved(next)
      setDraft(next)
      setChangedAt(data?.updatedAt ?? new Date().toISOString())
      setJustSaved(true)
      onSaved?.(next)
    } catch (e: any) {
      setError(e.message || t('authPolicy.saveFailed'))
    } finally {
      setSaving(false)
    }
  }

  const legend = 'text-xs font-medium text-foreground-secondary'
  const check = 'flex items-center gap-2 text-sm text-foreground-secondary'
  const note = 'text-xs text-foreground-muted'
  const MINUTES = [5, 10, 15, 30, 60, 120]
  const minuteOptions = (MINUTES.includes(draft.stepUpMinutes) ? MINUTES : [...MINUTES, draft.stepUpMinutes].sort((a, b) => a - b)).map(n => ({ value: String(n), label: t('authPolicy.minutes', { count: n }) }))

  return (
    <Card
      title={t('authPolicy.title')}
      hint={`${t('authPolicy.hint')} ${changedAt ? t('authPolicy.lastChanged', { date: when(changedAt, timeZone) }) : t('authPolicy.defaults')}`}
    >
      <div className="space-y-5 max-md:space-y-4">
        {error && (
          <div role="alert">
            <Banner ok={false}>{error}</Banner>
          </div>
        )}

        <fieldset disabled={!canWrite} className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-x-6 gap-y-5 max-md:gap-y-4 min-w-0">
          <fieldset className="space-y-2 min-w-0">
            <legend className={`${legend} mb-2`}>{t('authPolicy.allowed')}</legend>
            {SECOND_FACTORS.map(m => {
              const on = draft.allowedMethods.includes(m)
              const locked = on && (lastStrong(m) || !!needed[m])
              return (
                <div key={m}>
                  <Toggle size="sm" label={t(`authPolicy.factors.${FACTOR_KEY[m]}`)} checked={on} disabled={!canWrite || locked} onChange={() => patch({ allowedMethods: toggle(draft.allowedMethods, m) })} />
                  {on && needed[m] && <p className={`${note} ps-11`}>{t(`authPolicy.needed.${needed[m]}`)}</p>}
                </div>
              )
            })}
            <p className={note}>{t('authPolicy.keepStrong')}</p>
          </fieldset>

          <fieldset className="space-y-2 min-w-0">
            <legend className={`${legend} mb-2`}>{t('authPolicy.requirePasskey')}</legend>
            {ROLES.map(r => (
              <label key={r.id} className={check}>
                <input type="checkbox" className="accent-accent-500" checked={draft.requirePasskeyRoles.includes(r.id)} onChange={() => patch({ requirePasskeyRoles: toggle(draft.requirePasskeyRoles, r.id) })} />
                {t(`authPolicy.roles.${r.key}`)}
              </label>
            ))}
            <p className={note}>{t('authPolicy.rolesNote')}</p>
          </fieldset>

          <fieldset className="space-y-2 min-w-0">
            <legend className={`${legend} mb-2`}>{t('authPolicy.confirmBefore')}</legend>
            {STEP_UP_GROUPS.map(g => (
              <div key={g}>
                <Toggle size="sm" label={t(`authPolicy.stepUp.${g}`)} checked={draft.stepUp.includes(g)} disabled={!canWrite} onChange={() => patch({ stepUp: toggle(draft.stepUp, g) })} />
              </div>
            ))}
            <p className={note}>{t('authPolicy.ownMethods')}</p>
          </fieldset>

          <div className="min-w-0 space-y-1.5">
            <span className={`${legend} block`}>{t('authPolicy.minimum')}</span>
            <SegmentedControl
              ariaLabel={t('authPolicy.minimum')}
              value={String(draft.minFactors) as '1' | '2'}
              onChange={v => patch({ minFactors: Number(v) as 1 | 2 })}
              options={[
                { value: '1', label: '1' },
                { value: '2', label: '2' },
              ]}
            />
            <p className={note}>{t('authPolicy.minimumNote')}</p>
          </div>

          <FormField label={t('authPolicy.lasts')} htmlFor="step-up-minutes">
            <AdminSelect id="step-up-minutes" ariaLabel={t('authPolicy.lasts')} value={String(draft.stepUpMinutes)} options={minuteOptions} onChange={v => patch({ stepUpMinutes: Number(v) })} />
          </FormField>
        </fieldset>

        {canWrite ? (
          <div className="flex items-center gap-3 flex-wrap">
            <FormButton type="button" onClick={save} disabled={saving || !dirty}>
              {saving ? t('authPolicy.saving') : t('authPolicy.save')}
            </FormButton>
            {dirty && !saving && (
              <FormButton type="button" variant="secondary" onClick={() => setDraft(saved)}>
                {t('authPolicy.discard')}
              </FormButton>
            )}
            {justSaved && !dirty && <span className="text-sm text-green-600 dark:text-green-400">{t('authPolicy.saved')}</span>}
          </div>
        ) : (
          <p className={note}>{t('authPolicy.readOnly')}</p>
        )}
      </div>
    </Card>
  )
}
