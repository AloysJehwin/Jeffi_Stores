'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { codeLabel } from '@/lib/i18n/code-label'
import { Play, Power, PowerOff, RotateCcw, Server, Square } from 'lucide-react'
import { ActionButton, useActionToast } from '@/components/admin/kit'
import DeprovisionDialog from './DeprovisionDialog'

// Operator actions on a tenant: Provision / Retry / Deprovision (Stop & deprovision while a build runs) + test-tenant-only
// Disable/Enable instance. Rendered in the tenant detail header.
export default function TenantActions({
  tenantId,
  slug,
  status,
  instanceState,
  jobStatus,
  jobStep,
  rolledBack,
  retentionDays = 30,
  locked,
}: {
  tenantId: string
  slug: string
  status: string
  instanceState: string
  /** Latest provisioning job, so a run in flight hides Provision and a failure offers Retry. */
  jobStatus?: string | null
  jobStep?: string | null
  rolledBack?: boolean
  /** Days a deprovisioned store's kept data stays (archiveRetentionDays). */
  retentionDays?: number
  /** Why the lifecycle actions are disabled (Jeffi Stores: deployed by the release pipeline). */
  locked?: string
}) {
  const t = useTranslations('controller.console')
  const router = useRouter()
  const toast = useActionToast()
  const [deprovisionOpen, setDeprovisionOpen] = useState(false)

  const call = (path: string, body?: object) => async () => {
    const res = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    }).catch(() => null)
    const data = await res?.json().catch(() => ({}))
    if (!res) return toast.error(t('tenantDetail.actions.networkError'))
    if (!res.ok) return toast.error(data?.error || t('tenantDetail.actions.failed'))
    toast.success(t('tenantDetail.actions.done'))
    router.refresh()
  }

  const isTest = slug === 'test'
  const stopped = instanceState === 'stopped'
  const inFlight = jobStatus === 'pending' || jobStatus === 'running'
  const failed = jobStatus === 'failed'
  // Rollback deleted what the run had built, so resuming mid-way is not available, only a fresh provision.
  // A deprovisioned store's build (stopped, it stays failed) is never resumed.
  const canResume = failed && !rolledBack && status !== 'terminated'
  // A live, half-built or rolled-back store can be torn down; a build still going is stopped first.
  const canDeprovision = status === 'active' || status === 'provisioning' || status === 'suspended'
  const base = `/api/admin/ecom/customers/${tenantId}`
  const progress = jobStep ? t('tenantDetail.actions.provisioningStep', { step: codeLabel(t, 'provisioningSteps', jobStep) }) : t('tenantDetail.actions.provisioning')

  return (
    <>
      {inFlight && (
        <span className="inline-flex max-w-full items-center gap-2 px-3 h-control whitespace-nowrap rounded-lg border border-border-default text-sm text-foreground-secondary min-w-0">
          <span className="w-1.5 h-1.5 shrink-0 rounded-full bg-amber-500 animate-pulse" />
          <span className="truncate" title={progress}>{progress}</span>
        </span>
      )}

      {canResume && (
        <ActionButton variant="primary" action={{ label: jobStep != null ? t('tenantDetail.actions.retryFrom', { step: codeLabel(t, 'provisioningSteps', jobStep) }) : t('tenantDetail.actions.retryFromLast'), icon: RotateCcw, onClick: call(`${base}/retry`), disabled: !!locked, compact: true }} />
      )}

      {(status === 'provisioning' || (status === 'suspended' && rolledBack)) && !inFlight && (
        <ActionButton variant="primary" action={{ label: failed ? t('tenantDetail.actions.startFresh') : t('tenantDetail.actions.provision'), icon: Play, onClick: call(`${base}/provision`), disabled: !!locked, compact: true }} />
      )}

      {isTest && status === 'active' && (
        <ActionButton
          action={{
            label: stopped ? t('tenantDetail.actions.enableInstance') : t('tenantDetail.actions.disableInstance'),
            icon: stopped ? Power : PowerOff,
            onClick: call(`${base}/disable-instance`, { action: stopped ? 'enable' : 'disable' }),
            disabled: !!locked,
            confirm: stopped ? undefined : t('tenantDetail.actions.disableConfirm'),
            compact: true,
          }}
        />
      )}

      {canDeprovision && (
        <>
          <ActionButton action={{ label: inFlight ? t('tenantDetail.actions.stopAndDeprovision') : t('tenantDetail.actions.deprovision'), icon: inFlight ? Square : Server, danger: true, onClick: () => setDeprovisionOpen(true), disabled: !!locked, compact: true }} />
          <DeprovisionDialog
            open={deprovisionOpen}
            slug={slug}
            retentionDays={retentionDays}
            building={inFlight}
            onClose={() => setDeprovisionOpen(false)}
            onConfirm={async keep => {
              await call(`${base}/deprovision`, { confirm: true, keep })()
              setDeprovisionOpen(false)
            }}
          />
        </>
      )}

      {locked && <span className="w-full text-right text-xs text-foreground-muted [contain:inline-size]">{locked}</span>}

      {isTest && stopped && <span className="w-full text-right text-xs text-amber-600 dark:text-amber-400 [contain:inline-size]">{t('tenantDetail.actions.instanceStopped')}</span>}
    </>
  )
}
