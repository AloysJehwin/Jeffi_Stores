'use client'

import { useState, useEffect } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { SkeletonRows } from './_components/Skeleton'
import { Card } from './_components/Card'
import { useToast } from '@/contexts/ToastContext'
import { useConfirm } from '@/contexts/ConfirmContext'
import { disabledBtn, fieldRow, primaryBtn } from '../onboard/ui'

interface Domain {
  id: string
  domain: string
  status: string
  verification_token: string | null
}

// i18n-keys: controller.ecom.domains.connect.status.*
const STATUS_KEY: Record<string, string> = {
  pending: 'pending',
  'dns-verified': 'dnsVerified',
  'cert-pending': 'certPending',
  verified: 'verified',
  failed: 'failed',
  expired: 'expired',
}
const rowBtn = `text-xs px-3 py-1 rounded-xl border border-border-default text-foreground-secondary hover:bg-surface-secondary ${disabledBtn}`

/** Domains the owner already has, pointed at the store (or with siteId at that Showcase site; slug is then its site- label). Buying one is DomainPurchase. */
export default function CustomDomains({
  tenantId,
  slug,
  maxDomains,
  siteId,
  ownDomainPlan = null,
}: {
  tenantId: string
  slug: string
  maxDomains: number
  siteId?: string
  /** Cheapest plan that connects an owned domain; null when none does. */
  ownDomainPlan?: string | null
}) {
  const t = useTranslations('controller.ecom')
  const mono = (chunks: React.ReactNode) => <span className="font-mono text-foreground">{chunks}</span>
  const wrap = (chunks: React.ReactNode) => <span className="font-mono text-foreground break-all">{chunks}</span>
  const { showToast } = useToast()
  const confirm = useConfirm()
  const [domains, setDomains] = useState<Domain[]>([])
  const [loaded, setLoaded] = useState(false)
  const [cnameTarget, setCnameTarget] = useState(`${slug}.jeffistores.in`)
  const [aRecord, setARecord] = useState<string | null>(null)
  const [newDomain, setNewDomain] = useState('')
  const [busy, setBusy] = useState(false)

  async function del(id: string, domain: string) {
    const ok = await confirm({
      title: t('domains.connect.removeTitle'),
      message: t(siteId ? 'domains.connect.removeSite' : 'domains.connect.removeStore', { domain }),
      confirmLabel: t('domains.connect.remove'),
      variant: 'danger',
    })
    if (!ok) return
    setBusy(true)
    const res = await fetch(`/api/ecom/domains/${id}`, { method: 'DELETE' })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) showToast(data.error ?? t('domains.connect.deleteError'), 'error')
    await load()
    setBusy(false)
  }

  async function load() {
    const res = await fetch(`/api/ecom/domains?tenantId=${tenantId}${siteId ? `&siteId=${siteId}` : ''}`)
      .then(r => r.json())
      .catch(() => null)
    setLoaded(true)
    if (res?.domains) {
      setDomains(res.domains)
      if (res.cnameTarget) setCnameTarget(res.cnameTarget)
      setARecord(res.aRecord ?? null)
    }
  }
  useEffect(() => {
    load()
  }, [tenantId, siteId]) // eslint-disable-line react-hooks/exhaustive-deps -- reload per store

  async function addDomain() {
    setBusy(true)
    const res = await fetch('/api/ecom/domains', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(siteId ? { siteId, domain: newDomain } : { tenantId, domain: newDomain }),
    })
    const data = await res.json()
    if (!res.ok) {
      showToast(data.error, 'error')
      setBusy(false)
      return
    }
    setNewDomain('')
    showToast(data.instructions, 'info')
    await load()
    setBusy(false)
  }

  async function verify(id: string) {
    setBusy(true)
    const res = await fetch(`/api/ecom/domains/${id}/verify`, { method: 'POST' })
    const data = await res.json()
    if (!res.ok) showToast(data.error, 'error')
    else showToast(data.message, 'success')
    await load()
    setBusy(false)
  }

  // The plan's max_custom_domains (custom-domains.ts): Pro 1, Enterprise 3, none below.
  if (maxDomains === 0) {
    return (
      <Card title={t('domains.connect.title')}>
        <p className="text-sm text-foreground-secondary">
          {t.rich(ownDomainPlan ? 'domains.connect.availableOn' : 'domains.connect.notAvailable', {
            plan: ownDomainPlan ?? '',
            link: chunks => (
              <Link href="/dashboard/compute" className="font-semibold ecom-accent-text hover:underline">
                {chunks}
              </Link>
            ),
          })}
        </p>
      </Card>
    )
  }

  // Failed and expired claims don't hold a slot (custom-domains.ts).
  const used = domains.filter(d => d.status !== 'failed' && d.status !== 'expired').length

  const statusColor: Record<string, string> = {
    verified: 'org-sage org-sage-text',
    verifying: 'org-sand org-brown',
    pending: 'org-peach org-brown',
    'dns-verified': 'org-sand org-brown',
    'cert-pending': 'org-peach org-brown',
    failed: 'bg-[#f2d4cd] text-[#8a2e1f]',
    expired: 'bg-[#f2d4cd] text-[#8a2e1f]',
  }

  return (
    <Card title={t('domains.connect.title')} action={<span className="text-xs text-foreground-secondary">{t('domains.connect.used', { used: String(used), max: String(maxDomains) })}</span>}>
      <p className="mb-3 text-sm text-foreground-secondary">
        {t(siteId ? 'domains.connect.introSite' : 'domains.connect.introStore')}
      </p>

      {!loaded && <SkeletonRows rows={2} cols={3} />}
      {domains.map(d => (
        <div key={d.id} className="py-2.5 border-b border-border-default/60 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span className="font-mono text-foreground break-all">{d.domain}</span>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-medium ${statusColor[d.status] ?? ''}`}>
                {STATUS_KEY[d.status] ? t(`domains.connect.status.${STATUS_KEY[d.status]}`) : d.status}
              </span>
            </div>
            <div className="flex items-center gap-2">
              {d.status !== 'verified' && (
                <button
                  onClick={() => verify(d.id)}
                  disabled={busy}
                  className={rowBtn}
                >
                  {t('domains.connect.verify')}
                </button>
              )}
              <button
                onClick={() => del(d.id, d.domain)}
                disabled={busy}
                className={rowBtn}
              >
                {t('domains.connect.delete')}
              </button>
            </div>
          </div>
          {(d.status === 'pending' || d.status === 'dns-verified') && (
            <ol className="mt-1 text-xs text-foreground-secondary list-decimal pl-4 space-y-0.5">
              {d.status === 'pending' && d.verification_token && (
                <li>
                  TXT <span className="font-mono text-foreground">_jeffi.{d.domain}</span> ={' '}
                  <span className="font-mono text-foreground break-all">{d.verification_token}</span>
                </li>
              )}
              <li>
                CNAME <span className="font-mono text-foreground">{d.domain}</span> →{' '}
                <span className="font-mono text-foreground break-all">{cnameTarget}</span>
                {aRecord && (
                  <>
                    {' '}{t.rich('domains.connect.rootRecord', { ip: aRecord, mono })}
                  </>
                )}
              </li>
            </ol>
          )}
          {(d.status === 'failed' || d.status === 'expired') && (
            <div className="mt-1 text-xs text-foreground-secondary">{t('domains.connect.deleteAgain')}</div>
          )}
        </div>
      ))}

      {used < maxDomains && (
        <div className="mt-4 space-y-2">
          <div className="flex gap-2">
            <input
              value={newDomain}
              onChange={e => setNewDomain(e.target.value)}
              placeholder="shop.yourbrand.com"
              aria-label={t('domains.connect.inputAria')}
              className="min-w-0 flex-1 rounded-xl border border-border-default bg-surface px-3 py-2 text-sm text-foreground ecom-field"
            />
            <button onClick={addDomain} disabled={busy || !newDomain} className={`${primaryBtn} ${fieldRow}`}>
              {t('domains.connect.add')}
            </button>
          </div>
          <p className="text-xs text-foreground-secondary">
            {t('domains.connect.afterAdding')}
          </p>
          <ol className="text-xs text-foreground-secondary list-decimal pl-4 space-y-1">
            <li>{t.rich('domains.connect.txtStep', { host: '_jeffi.<domain>', mono, wrap })}</li>
            <li>
              {aRecord
                ? t.rich('domains.connect.pointStep', { target: cnameTarget, ip: aRecord, mono, wrap })
                : t.rich('domains.connect.pointStepNoA', { target: cnameTarget, mono, wrap })}
            </li>
          </ol>
          <p className="text-xs text-foreground-secondary">{t('domains.connect.thenVerify')}</p>
        </div>
      )}
    </Card>
  )
}
