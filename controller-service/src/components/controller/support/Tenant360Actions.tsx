'use client'

import { createContext, useContext, useId, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Send } from 'lucide-react'
import IconButton from '@/components/ui/IconButton'
import AdminSelect from '@/components/admin/AdminSelect'
import { FormButton, FormField, NumberInput, TextArea } from '@/components/admin/kit/form'
import {
  MAX_TRIAL_EXTENSION_DAYS,
  type ResendableEmail,
  type Tenant360Step,
  type Tenant360TrialLine,
  type TenantActionRequest,
  type TenantActionResponse,
} from '@controller/lib/owner-support/types'
import { serverText } from './text'

// i18n-keys: controller.console.support.actions.emailName.*
// i18n-keys: controller.console.support.actions.resendConfirm.*

type Result = { ok: boolean; text: string } | null

/** The inbox's info pane loads Tenant 360 on the client, so it supplies its own reload after an action. */
export const TenantReloadContext = createContext<(() => void) | null>(null)

function useTenantAction(tenantId: string) {
  const t = useTranslations('controller.console')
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
      setResult({ ok, text: data?.message ?? data?.error ?? (ok ? t('support.actions.done') : t('support.actions.failed')) })
      if (ok) {
        router.refresh()
        reload?.()
      }
      return ok
    } catch {
      setResult({ ok: false, text: t('support.actions.unreachable') })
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
    <p role={result.ok ? 'status' : 'alert'} className={`break-words text-xs ${result.ok ? 'text-green-700 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
      {result.text}
    </p>
  )
}

function ConfirmRow({ text, pending, onConfirm, onCancel }: { text: string; pending: boolean; onConfirm: () => void; onCancel: () => void }) {
  const t = useTranslations('controller.console')
  const tc = useTranslations('common')
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border-default bg-surface-secondary px-3 py-2">
      <p className="min-w-40 flex-1 break-words text-sm text-foreground">{text}</p>
      <FormButton type="button" onClick={onConfirm} pending={pending} pendingLabel={t('support.actions.working')}>
        {tc('actions.confirm')}
      </FormButton>
      <FormButton type="button" variant="secondary" onClick={onCancel} disabled={pending}>
        {tc('actions.cancel')}
      </FormButton>
    </div>
  )
}

export function RetryProvisioning({ tenantId, steps }: { tenantId: string; steps: Pick<Tenant360Step, 'id' | 'label'>[] }) {
  const t = useTranslations('controller.console')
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
        <div className="min-w-0 max-w-full">
          <label htmlFor={selectId} className="mb-1.5 block text-xs font-medium text-foreground-secondary">
            {t('support.actions.retryFrom')}
          </label>
          <AdminSelect
            id={selectId}
            sm
            className="min-w-48 max-w-full"
            value={from}
            onChange={setFrom}
            disabled={confirming || pending}
            placeholder={t('support.actions.whereStopped')}
            options={[{ value: '', label: t('support.actions.whereStopped') }, ...steps.map(s => ({ value: s.id, label: s.label }))]}
          />
        </div>
        {!confirming && (
          <FormButton type="button" onClick={() => setConfirming(true)} disabled={pending}>
            {t('support.actions.retryProvisioning')}
          </FormButton>
        )}
      </div>
      {confirming && (
        <ConfirmRow
          text={fromLabel ? t('support.actions.retryConfirmFrom', { step: fromLabel }) : t('support.actions.retryConfirm')}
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
  const t = useTranslations('controller.console')
  const tc = useTranslations('common')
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
          {t('support.actions.extendTrial')}
        </FormButton>
        <p className="text-xs text-foreground-muted">{t('support.actions.autopayNote')}</p>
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
          {t('support.actions.extendTrial')}
        </FormButton>
      )}
      {open && (
        <div className="space-y-3 rounded-lg border border-border-default p-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[8rem_minmax(0,1fr)]">
            <FormField label={t('support.actions.days')} htmlFor={`${id}-days`} hint={t('support.actions.daysHint', { max: MAX_TRIAL_EXTENSION_DAYS })} error={days && !daysOk ? t('support.actions.daysError', { max: MAX_TRIAL_EXTENSION_DAYS }) : undefined}>
              <NumberInput id={`${id}-days`} min={1} max={MAX_TRIAL_EXTENSION_DAYS} step={1} value={days} onChange={e => setDays(e.target.value)} disabled={confirming || pending} />
            </FormField>
            <FormField label={t('support.actions.reason')} htmlFor={`${id}-reason`} hint={t('support.actions.reasonHint')} required>
              <TextArea id={`${id}-reason`} rows={2} value={reason} onChange={e => setReason(e.target.value)} disabled={confirming || pending} />
            </FormField>
          </div>
          {confirming ? (
            <ConfirmRow text={t('support.actions.extendConfirm', { label: line.label, count: n })} pending={pending} onConfirm={go} onCancel={() => setConfirming(false)} />
          ) : (
            <div className="flex gap-2">
              <FormButton type="button" onClick={() => setConfirming(true)} disabled={!daysOk || !reasonOk || pending}>
                {t('support.actions.review')}
              </FormButton>
              <FormButton type="button" variant="secondary" onClick={() => setOpen(false)}>
                {tc('actions.cancel')}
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
  const t = useTranslations('controller.console')
  const emailName = t(`support.actions.emailName.${email}`)
  const { pending, result, run } = useTenantAction(tenantId)
  const [confirming, setConfirming] = useState(false)

  async function go() {
    await run({ action: 'resend_email', email })
    setConfirming(false)
  }

  return (
    <div className="space-y-2">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm text-foreground">{emailName}</p>
          {!available && reason && <p className="break-words text-xs text-foreground-muted">{serverText(t, reason)}</p>}
        </div>
        {!confirming && (
          <IconButton icon={Send} label={t('support.actions.resend', { email: emailName })} size="sm" variant="accent" onClick={() => setConfirming(true)} disabled={!available || pending} />
        )}
      </div>
      {confirming && <ConfirmRow text={t(`support.actions.resendConfirm.${email}`)} pending={pending} onConfirm={go} onCancel={() => setConfirming(false)} />}
      <ResultLine result={result} />
    </div>
  )
}
