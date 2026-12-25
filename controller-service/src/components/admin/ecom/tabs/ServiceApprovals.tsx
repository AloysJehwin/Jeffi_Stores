'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { createFormatters } from '@jeffi/i18n'
import { Check, Send, X } from 'lucide-react'
import { ActionButton, StatusBadge, humanize, useActionToast } from '@/components/admin/kit'
import AIEnrichButton, { controllerEnrichEndpoint } from '@/components/admin/AIEnrichButton'
import type { ServiceApproval } from '@/lib/tenant-registry'
import { KYC_STATUS } from '../cells'
import { KybBadge, KybBlocked, kybBlock, type KybBlock, type KybReadiness } from './KybGate'
import { known } from './tabs-text'

// i18n-keys: controller.console.tenantTabs.approvals.status.*

const LABEL_KEY: Record<string, 'messagingApi' | 'documentsApi'> = { messaging: 'messagingApi', documents: 'documentsApi' }

/** Per-service approval for Messaging / Documents (sign-up or a later request), with each service's KYB. */
export default function ServiceApprovals({
  tenantId,
  services,
  approvals,
  readiness = {},
}: {
  tenantId: string
  services: string[]
  approvals: ServiceApproval[]
  readiness?: Partial<Record<string, KybReadiness>>
}) {
  const t = useTranslations('controller.console')
  const f = createFormatters(useLocale())
  const label = (s: string) => (LABEL_KEY[s] ? t(`tenantTabs.shared.${LABEL_KEY[s]}`) : s)
  const router = useRouter()
  const toast = useActionToast()
  const [rejecting, setRejecting] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [blocked, setBlocked] = useState<{ service: string; block: KybBlock } | null>(null)
  const rows = services
    .filter(s => s === 'messaging' || s === 'documents')
    .map(s => approvals.find(a => a.service === s) ?? { service: s, status: 'approved', requested_at: '', reviewed_at: null, note: t('tenantTabs.approvals.legacyNote') })
  if (!rows.length) return null

  // `force` approves a service whose KYB isn't complete (the route answers 409 with what's missing otherwise).
  async function decide(service: string, decision: 'approved' | 'rejected', force = false) {
    const r = await fetch(`/api/admin/ecom/customers/${tenantId}/services`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ service, decision, note: decision === 'rejected' ? note : undefined, force: force || undefined }),
    }).catch(() => null)
    const d = await r?.json().catch(() => ({}))
    const block = kybBlock(r?.status, d)
    if (block) {
      setRejecting(null)
      return setBlocked({ service, block })
    }
    if (!r?.ok) return toast.error(d?.error || t('tenantTabs.shared.failed'))
    toast.success(t(`tenantTabs.approvals.${decision}Toast`, { service: label(service) }))
    setBlocked(null)
    setRejecting(null)
    setNote('')
    router.refresh()
  }

  return (
    <section data-card="" className="rounded-xl border border-border-default p-4 sm:p-5 bg-surface-elevated min-w-0">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground mb-1">{t('tenantTabs.approvals.title')}</h2>
      <p className="text-xs text-foreground-muted mb-4">
        {t('tenantTabs.approvals.intro')}
      </p>
      <div className="divide-y divide-border-default">
        {rows.map(a => (
          <div key={a.service} className="py-3 first:pt-0 last:pb-0 min-w-0">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <span className="text-sm font-medium text-foreground">{label(a.service)}</span>
              <StatusBadge status={a.status} map={KYC_STATUS} label={known(t, 'tenantTabs.approvals.status', a.status) ?? humanize(a.status)} />
              <KybBadge readiness={readiness[a.service]} />
              <span className="text-xs text-foreground-muted min-w-0 break-words">
                {a.status === 'pending' && a.requested_at
                  ? t('tenantTabs.approvals.requested', { date: f.date(a.requested_at, { year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }) })
                  : a.note}
              </span>
              {a.status === 'pending' && (
                <div className="flex flex-wrap gap-2 sm:ms-auto">
                  <ActionButton variant="primary" action={{ label: t('tenantTabs.shared.approve'), icon: Check, onClick: () => decide(a.service, 'approved') }} />
                  <ActionButton
                    action={{
                      label: t('tenantTabs.shared.reject'),
                      icon: X,
                      danger: true,
                      onClick: () => {
                        setBlocked(null)
                        setRejecting(rejecting === a.service ? null : a.service)
                      },
                    }}
                  />
                </div>
              )}
            </div>
            {blocked?.service === a.service && (
              <div className="mt-3">
                <KybBlocked block={blocked.block} onForce={() => decide(a.service, 'approved', true)} onCancel={() => setBlocked(null)} />
              </div>
            )}
            {rejecting === a.service && (
              <div className="mt-3 flex flex-wrap gap-2">
                <input value={note} onChange={e => setNote(e.target.value)} placeholder={t('tenantTabs.approvals.reasonPlaceholder')} className="field-md min-w-0 flex-1 basis-56 border border-border-default bg-surface text-foreground" />
                <AIEnrichButton placement="inline" fieldLabel={t('tenantTabs.approvals.reasonPlaceholder')} value={note} onChange={setNote} scope="settings:write" endpoint={controllerEnrichEndpoint('tenants')} format="plain" maxLength={300} write context={`Jeffi Stores is rejecting a store owner's request to enable the ${a.service} service (WhatsApp/SMS/email messaging or document APIs) on its ecom platform in India. Write a polite, specific one- or two-sentence reason; the owner receives it by email.`} />
                <ActionButton action={{ label: t('tenantTabs.approvals.sendRejection'), icon: Send, danger: true, disabled: !note.trim(), onClick: () => decide(a.service, 'rejected') }} />
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  )
}
