'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Check, Send, X } from 'lucide-react'
import { ActionButton, useActionToast } from '@/components/admin/kit'
import AIEnrichButton, { controllerEnrichEndpoint } from '@/components/admin/AIEnrichButton'
import { KybBadge, KybBlocked, kybBlock, type KybBlock, type KybReadiness } from './KybGate'
import type { Translate } from './tabs-text'

export default function KycActionButtons({
  tenantId,
  mode = 'pending',
  kyb,
  store = true,
  labels,
  abroad = false,
}: {
  tenantId: string
  // 'pending' = show Approve+Reject; 'retry' = an approved Mandatory store with no payment link: retry it, or switch to Optional
  mode?: 'pending' | 'retry'
  /** KYB of what approving switches on: the store, or an API workspace's pending services. */
  kyb?: KybReadiness
  /** Approving switches on a store (payment choice, checkout); false for an API workspace's KYC and services. */
  store?: boolean
  /** Service names for this workspace in the KYB gate's answer (KybBlocked). */
  labels?: Partial<Record<string, string>>
  /** A store outside India: payment starts as Optional until international cards are in (D5). */
  abroad?: boolean
}) {
  const t = useTranslations('controller.console')
  const router = useRouter()
  const toast = useActionToast()
  const [showReject, setShowReject] = useState(false)
  const [note, setNote] = useState('')
  const [paymentRequired, setPaymentRequired] = useState(!abroad)
  const [blocked, setBlocked] = useState<KybBlock | null>(null)

  // Approve, or re-run it for an approved store whose Razorpay step failed. `force` goes past an incomplete KYB.
  async function approve(retry: boolean, force = false) {
    const res = await fetch(`/api/admin/ecom/kyc/${tenantId}/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ paymentRequired, force: force || undefined }),
    }).catch(() => null)
    const data = await res?.json().catch(() => ({}))
    const block = kybBlock(res?.status, data)
    if (block) return setBlocked(block)
    if (!res?.ok || !data?.ok) return toast.error(data?.error || t('tenantTabs.shared.failed'))
    setBlocked(null)
    toast.success(approvedMessage(t, data, retry))
    router.refresh()
  }

  async function reject() {
    if (!note.trim()) return toast.error(t('tenantTabs.kyc.actions.reasonNeeded'))
    const res = await fetch(`/api/admin/ecom/kyc/${tenantId}/reject`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ note }),
    }).catch(() => null)
    const data = await res?.json().catch(() => ({}))
    if (!res?.ok) return toast.error(data?.error || t('tenantTabs.shared.failed'))
    router.refresh()
  }

  const choice = <PaymentChoice value={paymentRequired} onChange={setPaymentRequired} />

  if (blocked) {
    return (
      <div className="w-full basis-full">
        <KybBlocked
          block={blocked}
          labels={labels}
          forceLabel={mode === 'retry' ? t('tenantTabs.kyc.actions.continueAnyway') : t('tenantTabs.kyc.gate.approveAnyway')}
          cancelLabel={mode === 'retry' ? t('tenantTabs.kyc.actions.back') : t('tenantTabs.kyc.gate.keepInReview')}
          onForce={() => approve(mode === 'retry', true)}
          onCancel={() => setBlocked(null)}
        />
      </div>
    )
  }

  if (mode === 'retry') {
    return (
      <div className="flex flex-wrap items-center gap-2">
        {choice}
        <ActionButton
          variant="primary"
          action={
            paymentRequired
              ? { label: t('tenantTabs.kyc.actions.resendLink'), icon: Send, onClick: () => approve(true) }
              : {
                  label: t('tenantTabs.kyc.actions.startBuild'),
                  icon: Check,
                  onClick: () => approve(true),
                  confirm: { title: t('tenantTabs.kyc.actions.startBuildTitle'), message: t('tenantTabs.kyc.actions.startBuildMessage'), confirmLabel: t('tenantTabs.kyc.actions.startBuild') },
                }
          }
        />
      </div>
    )
  }

  if (showReject) {
    return (
      <div className="flex w-full flex-col gap-2 sm:w-80">
        <AIEnrichButton fieldLabel={t('tenantTabs.kyc.actions.reasonPlaceholder')} value={note} onChange={setNote} scope="settings:write" endpoint={controllerEnrichEndpoint('tenants')} format="plain" multiline write maxLength={500} context="Jeffi Stores is rejecting a store owner's KYC/KYB submission on its ecom platform in India. Write a polite, specific note telling the owner what was wrong with their documents and what to resubmit; the owner receives it by email.">
          <textarea
            className="w-full rounded-lg border border-border-default bg-surface px-3 py-2 text-sm text-foreground resize-none h-20 focus:outline-none focus:ring-2 focus:ring-red-400"
            placeholder={t('tenantTabs.kyc.actions.reasonPlaceholder')}
            value={note}
            onChange={e => setNote(e.target.value)}
          />
        </AIEnrichButton>
        <div className="flex flex-wrap gap-2">
          <ActionButton action={{ label: t('tenantTabs.kyc.actions.confirmReject'), icon: X, danger: true, onClick: reject, disabled: !note.trim() }} />
          <ActionButton action={{ label: t('tenantTabs.shared.cancel'), onClick: () => setShowReject(false) }} />
        </div>
      </div>
    )
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <KybBadge readiness={kyb} />
      {store && choice}
      <ActionButton action={{ label: t('tenantTabs.shared.reject'), icon: X, danger: true, onClick: () => setShowReject(true) }} />
      <ActionButton
        variant="primary"
        action={{
          label: t('tenantTabs.shared.approve'),
          icon: Check,
          onClick: () => approve(false),
          confirm: !store
            ? { title: t('tenantTabs.kyc.actions.approveTitle'), message: t('tenantTabs.kyc.actions.approveMessage'), confirmLabel: t('tenantTabs.shared.approve') }
            : paymentRequired
              ? {
                  title: t('tenantTabs.kyc.actions.mandatoryTitle'),
                  message: t('tenantTabs.kyc.actions.mandatoryMessage'),
                  confirmLabel: t('tenantTabs.shared.approve'),
                }
              : { title: t('tenantTabs.kyc.actions.optionalTitle'), message: t('tenantTabs.kyc.actions.optionalMessage'), confirmLabel: t('tenantTabs.shared.approve') },
        }}
      />
    </div>
  )
}

/** Payment: Mandatory | Optional, one control tall so it lines up with the buttons beside it. */
function PaymentChoice({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  const t = useTranslations('controller.console')
  const option = (v: boolean, label: string, hint: string) => (
    <button
      type="button"
      aria-pressed={value === v}
      title={hint}
      onClick={() => onChange(v)}
      className={`h-full rounded-md px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 ${
        value === v ? 'bg-accent-500 text-white' : 'text-foreground-muted hover:bg-surface-secondary hover:text-foreground'
      }`}
    >
      {label}
    </button>
  )
  return (
    <div role="group" aria-label={t('tenantTabs.kyc.actions.payment')} className="inline-flex h-control items-center gap-0.5 rounded-lg border border-border-default bg-surface-elevated p-0.5">
      <span className="px-1.5 text-xs text-foreground-muted">{t('tenantTabs.kyc.actions.payment')}</span>
      {option(true, t('tenantTabs.kyc.actions.mandatory'), t('tenantTabs.kyc.actions.mandatoryHint'))}
      {option(false, t('tenantTabs.kyc.actions.optional'), t('tenantTabs.kyc.actions.optionalHint'))}
    </div>
  )
}

// Mandatory answers with a checkout link; Optional starts the build.
function approvedMessage(t: Translate, data: { checkoutUrl?: string }, retry: boolean): string {
  if (data.checkoutUrl) return retry ? t('tenantTabs.kyc.actions.linkGenerated') : t('tenantTabs.kyc.actions.linkSent')
  return retry ? t('tenantTabs.kyc.actions.buildStarted') : t('tenantTabs.kyc.actions.setupStarted')
}
