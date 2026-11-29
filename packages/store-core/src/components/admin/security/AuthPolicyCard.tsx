'use client'

import { useState } from 'react'
import Toggle from '@/components/ui/Toggle'
import AdminSelect from '@/components/admin/AdminSelect'
import { Banner, Card, FormButton, FormField, SegmentedControl } from '@/components/admin/kit'
import { FACTOR_LABELS, SECOND_FACTORS, STEP_UP_GROUPS, STEP_UP_LABELS, STRONG_FACTORS, type AuthPolicy, type SecondFactor } from '@/lib/auth/factors'

const ROLES: { id: string; label: string }[] = [
  { id: 'administrator', label: 'Administrator (platform operator)' },
  { id: 'super_admin', label: 'Super admin (store owner)' },
  { id: 'admin', label: 'Admin' },
  { id: 'moderator', label: 'Moderator' },
]

const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter(x => x !== v) : [...list, v])

export default function AuthPolicyCard({ policy, onSaved }: { policy: AuthPolicy; onSaved?: () => void }) {
  const [draft, setDraft] = useState<AuthPolicy>(policy)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')

  const patch = (p: Partial<AuthPolicy>) => {
    setDraft(d => ({ ...d, ...p }))
    setSaved(false)
  }

  const strongOn = draft.allowedMethods.filter(m => STRONG_FACTORS.includes(m))
  const lastStrong = (m: SecondFactor) => strongOn.length === 1 && strongOn[0] === m

  async function save() {
    setSaving(true)
    setError('')
    try {
      const res = await fetch('/api/admin/account/security/policy', {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draft),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error || 'Could not save the policy.')
      setSaved(true)
      onSaved?.()
    } catch (e: any) {
      setError(e.message || 'Could not save the policy.')
    } finally {
      setSaving(false)
    }
  }

  const legend = 'text-xs font-medium text-foreground-secondary'
  const check = 'flex items-center gap-2 text-sm text-foreground-secondary'
  const MINUTES = [5, 10, 15, 30, 60, 120]
  const minuteOptions = (MINUTES.includes(draft.stepUpMinutes) ? MINUTES : [...MINUTES, draft.stepUpMinutes].sort((a, b) => a - b)).map(n => ({ value: String(n), label: `${n} minutes` }))

  return (
    <Card title="Sign-in policy" hint="What every admin of this store must use. Owners only.">
      <div className="space-y-5">
        {error && (
          <div role="alert">
            <Banner ok={false}>{error}</Banner>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-x-6 gap-y-5">
          <fieldset className="space-y-2 min-w-0">
            <legend className={`${legend} mb-2`}>Allowed methods</legend>
            {SECOND_FACTORS.map(m => (
              <div key={m}>
                <Toggle size="sm" label={FACTOR_LABELS[m]} checked={draft.allowedMethods.includes(m)} disabled={draft.allowedMethods.includes(m) && lastStrong(m)} onChange={() => patch({ allowedMethods: toggle(draft.allowedMethods, m) })} />
              </div>
            ))}
            <p className="text-xs text-foreground-muted">Keep at least one of passkey and authenticator app on.</p>
          </fieldset>

          <fieldset className="space-y-2 min-w-0">
            <legend className={`${legend} mb-2`}>Require a passkey for</legend>
            {ROLES.map(r => (
              <label key={r.id} className={check}>
                <input type="checkbox" className="accent-accent-500" checked={draft.requirePasskeyRoles.includes(r.id)} onChange={() => patch({ requirePasskeyRoles: toggle(draft.requirePasskeyRoles, r.id) })} />
                {r.label}
              </label>
            ))}
          </fieldset>

          <fieldset className="space-y-2 min-w-0">
            <legend className={`${legend} mb-2`}>Confirm again before</legend>
            {STEP_UP_GROUPS.map(g => (
              <div key={g}>
                <Toggle size="sm" label={STEP_UP_LABELS[g]} checked={draft.stepUp.includes(g)} onChange={() => patch({ stepUp: toggle(draft.stepUp, g) })} />
              </div>
            ))}
          </fieldset>

          <div className="min-w-0">
            <span className={`${legend} mb-1.5 block`}>Minimum sign-in methods set up</span>
            <SegmentedControl
              ariaLabel="Minimum sign-in methods set up"
              value={String(draft.minFactors) as '1' | '2'}
              onChange={v => patch({ minFactors: Number(v) as 1 | 2 })}
              options={[
                { value: '1', label: '1' },
                { value: '2', label: '2' },
              ]}
            />
          </div>

          <div className="min-w-0">
            <span className={`${legend} mb-1.5 block`}>Passkeys</span>
            <Toggle size="sm" label="A passkey sign-in counts as two factors" checked={draft.passkeyTwoFactor} onChange={v => patch({ passkeyTwoFactor: v })} />
          </div>

          <FormField label="Confirmation lasts" htmlFor="step-up-minutes">
            <AdminSelect id="step-up-minutes" ariaLabel="Confirmation lasts" value={String(draft.stepUpMinutes)} options={minuteOptions} onChange={v => patch({ stepUpMinutes: Number(v) })} />
          </FormField>
        </div>

        <div className="flex items-center gap-3">
          <FormButton type="button" onClick={save} disabled={saving}>
            {saving ? 'Saving…' : 'Save policy'}
          </FormButton>
          {saved && <span className="text-sm text-green-600 dark:text-green-400">Saved</span>}
        </div>
      </div>
    </Card>
  )
}
