'use client'

import { useState } from 'react'
import Toggle from '@/components/ui/Toggle'
import AdminSelect from '@/components/admin/AdminSelect'
import { Banner, Card, FormButton, FormField, SegmentedControl, when } from '@/components/admin/kit'
import { FACTOR_LABELS, normalizePolicy, SECOND_FACTORS, STEP_UP_GROUPS, STEP_UP_LABELS, STRONG_FACTORS, type AuthPolicy, type SecondFactor } from '@/lib/auth/factors'

// The admin sign-in policy every store's admin panel follows. Edited in the controller (Team & access › Sign-in
// policy); a store's own Account security only shows it.

const ROLES: { id: string; label: string }[] = [
  { id: 'administrator', label: 'Administrator (platform operator)' },
  { id: 'super_admin', label: 'Super admin (store owner)' },
  { id: 'admin', label: 'Admin' },
  { id: 'moderator', label: 'Moderator' },
]

const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter(x => x !== v) : [...list, v])
const same = (a: AuthPolicy, b: AuthPolicy) => JSON.stringify(normalizePolicy(a)) === JSON.stringify(normalizePolicy(b))

/** Methods the rest of the policy depends on, with why: they stay on while that setting does. */
function neededBy(p: AuthPolicy): Partial<Record<SecondFactor, string>> {
  const out: Partial<Record<SecondFactor, string>> = {}
  if (p.minFactors === 2) out.passkey = out.totp = 'Needed while two methods are required'
  else if (p.requirePasskeyRoles.length) out.passkey = 'Needed while a role requires a passkey'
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
      if (!res.ok) throw new Error(data?.error || 'Could not save the policy.')
      const next = data?.policy ? normalizePolicy(data.policy) : draft
      setSaved(next)
      setDraft(next)
      setChangedAt(data?.updatedAt ?? new Date().toISOString())
      setJustSaved(true)
      onSaved?.(next)
    } catch (e: any) {
      setError(e.message || 'Could not save the policy.')
    } finally {
      setSaving(false)
    }
  }

  const legend = 'text-xs font-medium text-foreground-secondary'
  const check = 'flex items-center gap-2 text-sm text-foreground-secondary'
  const note = 'text-xs text-foreground-muted'
  const MINUTES = [5, 10, 15, 30, 60, 120]
  const minuteOptions = (MINUTES.includes(draft.stepUpMinutes) ? MINUTES : [...MINUTES, draft.stepUpMinutes].sort((a, b) => a - b)).map(n => ({ value: String(n), label: `${n} minutes` }))

  return (
    <Card
      title="Admin sign-in policy"
      hint={`What every admin of every store must use to sign in, after their email code or Google. ${changedAt ? `Last changed ${when(changedAt)}.` : 'Defaults: nobody has changed it yet.'}`}
    >
      <div className="space-y-5">
        {error && (
          <div role="alert">
            <Banner ok={false}>{error}</Banner>
          </div>
        )}

        <fieldset disabled={!canWrite} className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-x-6 gap-y-5 min-w-0">
          <fieldset className="space-y-2 min-w-0">
            <legend className={`${legend} mb-2`}>Allowed methods</legend>
            {SECOND_FACTORS.map(m => {
              const on = draft.allowedMethods.includes(m)
              const locked = on && (lastStrong(m) || !!needed[m])
              return (
                <div key={m}>
                  <Toggle size="sm" label={FACTOR_LABELS[m]} checked={on} disabled={!canWrite || locked} onChange={() => patch({ allowedMethods: toggle(draft.allowedMethods, m) })} />
                  {on && needed[m] && <p className={`${note} pl-11`}>{needed[m]}</p>}
                </div>
              )
            })}
            <p className={note}>Keep at least one of passkey and authenticator app on: sensitive changes are confirmed with one of them.</p>
          </fieldset>

          <fieldset className="space-y-2 min-w-0">
            <legend className={`${legend} mb-2`}>Require a passkey for</legend>
            {ROLES.map(r => (
              <label key={r.id} className={check}>
                <input type="checkbox" className="accent-accent-500" checked={draft.requirePasskeyRoles.includes(r.id)} onChange={() => patch({ requirePasskeyRoles: toggle(draft.requirePasskeyRoles, r.id) })} />
                {r.label}
              </label>
            ))}
            <p className={note}>These roles are asked for a passkey after their email code, and set one up at their next sign-in if they have none.</p>
          </fieldset>

          <fieldset className="space-y-2 min-w-0">
            <legend className={`${legend} mb-2`}>Confirm again before</legend>
            {STEP_UP_GROUPS.map(g => (
              <div key={g}>
                <Toggle size="sm" label={STEP_UP_LABELS[g]} checked={draft.stepUp.includes(g)} disabled={!canWrite} onChange={() => patch({ stepUp: toggle(draft.stepUp, g) })} />
              </div>
            ))}
            <p className={note}>Changes to an admin’s own sign-in methods always ask.</p>
          </fieldset>

          <div className="min-w-0 space-y-1.5">
            <span className={`${legend} block`}>Minimum sign-in methods set up</span>
            <SegmentedControl
              ariaLabel="Minimum sign-in methods set up"
              value={String(draft.minFactors) as '1' | '2'}
              onChange={v => patch({ minFactors: Number(v) as 1 | 2 })}
              options={[
                { value: '1', label: '1' },
                { value: '2', label: '2' },
              ]}
            />
            <p className={note}>Recovery codes don’t count. Admins short of it set one up at their next sign-in.</p>
          </div>

          <FormField label="Confirmation lasts" htmlFor="step-up-minutes">
            <AdminSelect id="step-up-minutes" ariaLabel="Confirmation lasts" value={String(draft.stepUpMinutes)} options={minuteOptions} onChange={v => patch({ stepUpMinutes: Number(v) })} />
          </FormField>
        </fieldset>

        {canWrite ? (
          <div className="flex items-center gap-3 flex-wrap">
            <FormButton type="button" onClick={save} disabled={saving || !dirty}>
              {saving ? 'Saving…' : 'Save policy'}
            </FormButton>
            {dirty && !saving && (
              <FormButton type="button" variant="secondary" onClick={() => setDraft(saved)}>
                Discard
              </FormButton>
            )}
            {justSaved && !dirty && <span className="text-sm text-green-600 dark:text-green-400">Saved. Every admin panel follows it within a minute.</span>}
          </div>
        ) : (
          <p className={note}>You can view the policy; changing it needs Team &amp; access write.</p>
        )}
      </div>
    </Card>
  )
}
