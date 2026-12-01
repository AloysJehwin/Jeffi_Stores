'use client'

import { createContext, useContext, useId, useState } from 'react'
import { useRouter } from 'next/navigation'
import { FormButton, FormField, NumberInput, TextArea } from '@/components/admin/kit/form'
import {
  MAX_TRIAL_EXTENSION_DAYS,
  RESEND_LABEL,
  type ResendableEmail,
  type Tenant360Step,
  type Tenant360TrialLine,
  type TenantActionRequest,
  type TenantActionResponse,
} from '@controller/lib/owner-support/types'

const selectCls =
  'h-control rounded-lg border border-border-default bg-surface px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-accent-500/40'

type Result = { ok: boolean; text: string } | null

/** The inbox's info pane loads Tenant 360 on the client, so it supplies its own reload after an action. */
export const TenantReloadContext = createContext<(() => void) | null>(null)

function useTenantAction(tenantId: string) {
  const router = useRouter()
  const reload = useContext(TenantReloadContext)
  const [pending, setPending] = useState(false)
  const [result, setResult] = useState<Result>(null)

  async function run(body: TenantActionRequest): Promise<boolean> {
    setPending(true)
    setResult(null)
    try {
      const res = await fetch(`/api/admin/ecom/support/tenants/${tenantId}/actions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const data = (await res.json().catch(() => null)) as (Partial<TenantActionResponse> & { error?: string }) | null
      const ok = res.ok && data?.ok !== false
      setResult({ ok, text: data?.message ?? data?.error ?? (ok ? 'Done.' : 'That did not go through.') })
      if (ok) {
        router.refresh()
        reload?.()
      }
      return ok
    } catch {
      setResult({ ok: false, text: "Couldn't reach the server. Try again." })
      return false
    } finally {
      setPending(false)
    }
  }

  return { pending, result, run }
}

function ResultLine({ result }: { result: Result }) {
  if (!result) return null
  return (
    <p role={result.ok ? 'status' : 'alert'} className={`text-xs ${result.ok ? 'text-green-700 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
      {result.text}
    </p>
  )
}

function ConfirmRow({ text, pending, onConfirm, onCancel }: { text: string; pending: boolean; onConfirm: () => void; onCancel: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border-default bg-surface-secondary px-3 py-2">
      <p className="min-w-0 flex-1 text-sm text-foreground">{text}</p>
      <FormButton type="button" onClick={onConfirm} pending={pending} pendingLabel="Working…">
        Confirm
      </FormButton>
      <FormButton type="button" variant="secondary" onClick={onCancel} disabled={pending}>
        Cancel
      </FormButton>
    </div>
  )
}

export function RetryProvisioning({ tenantId, steps }: { tenantId: string; steps: Pick<Tenant360Step, 'id' | 'label'>[] }) {
  const { pending, result, run } = useTenantAction(tenantId)
  const [from, setFrom] = useState('')
  const [confirming, setConfirming] = useState(false)
  const selectId = useId()
  const fromLabel = steps.find(s => s.id === from)?.label

  async function go() {
    await run(from ? { action: 'retry_provisioning', fromStep: from } : { action: 'retry_provisioning' })
    setConfirming(false)
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-end gap-2">
        <div>
          <label htmlFor={selectId} className="mb-1.5 block text-xs font-medium text-foreground-secondary">
            Retry from step
          </label>
          <select id={selectId} value={from} onChange={e => setFrom(e.target.value)} disabled={confirming || pending} className={selectCls}>
            <option value="">Where it stopped</option>
            {steps.map(s => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </div>
        {!confirming && (
          <FormButton type="button" onClick={() => setConfirming(true)} disabled={pending}>
            Retry provisioning
          </FormButton>
        )}
      </div>
      {confirming && (
        <ConfirmRow
          text={fromLabel ? `Retry provisioning from "${fromLabel}"?` : 'Retry provisioning from where it stopped?'}
          pending={pending}
          onConfirm={go}
          onCancel={() => setConfirming(false)}
        />
      )}
      <ResultLine result={result} />
    </div>
  )
}

export function ExtendTrial({ tenantId, line }: { tenantId: string; line: Tenant360TrialLine }) {
  const { pending, result, run } = useTenantAction(tenantId)
  const [open, setOpen] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [days, setDays] = useState('7')
  const [reason, setReason] = useState('')
  const id = useId()

  if (line.onSubscription) {
    return (
      <div className="space-y-1">
        <FormButton type="button" variant="secondary" disabled>
          Extend trial
        </FormButton>
        <p className="text-xs text-foreground-muted">On autopay: the first charge is fixed with Razorpay, so the trial can&apos;t move from here.</p>
      </div>
    )
  }

  const n = Number(days)
  const daysOk = Number.isInteger(n) && n >= 1 && n <= MAX_TRIAL_EXTENSION_DAYS
  const reasonOk = reason.trim().length >= 3

  async function go() {
    const ok = await run({ action: 'extend_trial', lineId: line.id, days: n, reason: reason.trim() })
    setConfirming(false)
    if (ok) {
      setOpen(false)
      setReason('')
    }
  }

  return (
    <div className="space-y-2">
      {!open && (
        <FormButton type="button" variant="secondary" onClick={() => setOpen(true)}>
          Extend trial
        </FormButton>
      )}
      {open && (
        <div className="space-y-3 rounded-lg border border-border-default p-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[8rem_1fr]">
            <FormField label="Days" htmlFor={`${id}-days`} hint={`1 to ${MAX_TRIAL_EXTENSION_DAYS}`} error={days && !daysOk ? `Enter 1 to ${MAX_TRIAL_EXTENSION_DAYS}.` : undefined}>
              <NumberInput id={`${id}-days`} min={1} max={MAX_TRIAL_EXTENSION_DAYS} step={1} value={days} onChange={e => setDays(e.target.value)} disabled={confirming || pending} />
            </FormField>
            <FormField label="Reason" htmlFor={`${id}-reason`} hint="Kept in the audit log." required>
              <TextArea id={`${id}-reason`} rows={2} value={reason} onChange={e => setReason(e.target.value)} disabled={confirming || pending} />
            </FormField>
          </div>
          {confirming ? (
            <ConfirmRow text={`Extend "${line.label}" by ${n} day${n === 1 ? '' : 's'}?`} pending={pending} onConfirm={go} onCancel={() => setConfirming(false)} />
          ) : (
            <div className="flex gap-2">
              <FormButton type="button" onClick={() => setConfirming(true)} disabled={!daysOk || !reasonOk || pending}>
                Review
              </FormButton>
              <FormButton type="button" variant="secondary" onClick={() => setOpen(false)}>
                Cancel
              </FormButton>
            </div>
          )}
        </div>
      )}
      <ResultLine result={result} />
    </div>
  )
}

export function ResendEmail({ tenantId, email, available, reason }: { tenantId: string; email: ResendableEmail; available: boolean; reason: string | null }) {
  const { pending, result, run } = useTenantAction(tenantId)
  const [confirming, setConfirming] = useState(false)

  async function go() {
    await run({ action: 'resend_email', email })
    setConfirming(false)
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm text-foreground">{RESEND_LABEL[email]}</p>
          {!available && reason && <p className="text-xs text-foreground-muted">{reason}</p>}
        </div>
        {!confirming && (
          <FormButton type="button" variant="secondary" onClick={() => setConfirming(true)} disabled={!available || pending} aria-label={`Resend ${RESEND_LABEL[email]}`}>
            Resend
          </FormButton>
        )}
      </div>
      {confirming && <ConfirmRow text={`Send the ${email} email to the store's owner again?`} pending={pending} onConfirm={go} onCancel={() => setConfirming(false)} />}
      <ResultLine result={result} />
    </div>
  )
}
