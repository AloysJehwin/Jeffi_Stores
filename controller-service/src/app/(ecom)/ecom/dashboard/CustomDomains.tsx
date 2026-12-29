'use client'

import { useState, useEffect } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { ExternalLink } from 'lucide-react'
import { SkeletonRows } from './_components/Skeleton'
import { Card } from './_components/Card'
import { useToast } from '@/contexts/ToastContext'
import { useConfirm } from '@/contexts/ConfirmContext'
import { disabledBtn, fieldRow, primaryBtn } from '../onboard/ui'
import { Reveal } from '../_ui/motion'
import FadeSwap from './domains/FadeSwap'
import StatusRail from './domains/StatusRail'
import { DANGER } from './domains/tones'
import Ltr from '@/components/ui/Ltr'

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
const rowBtn = `inline-flex h-9 max-md:h-control items-center rounded-xl border border-border-default px-3 text-xs text-foreground-secondary hover:bg-surface-secondary ${disabledBtn}`
// Checks passed per status, on the rail ownership → pointing record → HTTPS → live.
const RAIL_AT: Record<string, number> = { pending: 0, verifying: 0, 'dns-verified': 1, 'cert-pending': 2, verified: 4 }
const STATUS_COLOR: Record<string, string> = {
  verified: 'org-sage org-sage-text',
  verifying: 'org-sand org-brown',
  pending: 'org-peach org-brown',
  'dns-verified': 'org-sand org-brown',
  'cert-pending': 'org-gold-soft text-foreground',
  failed: DANGER,
  expired: DANGER,
}

function DnsRecord({ type, name, value, note }: { type: string; name: string; value: string; note?: React.ReactNode }) {
  const t = useTranslations('controller.ecom')
  const [copied, setCopied] = useState(false)
  function copy() {
    navigator.clipboard.writeText(value).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    })
  }
  return (
    <li className="flex items-start gap-3 rounded-xl border border-border-default/60 bg-surface-elevated px-3 py-2.5 text-xs">
      <span className="org-gold-soft shrink-0 rounded-lg px-1.5 py-0.5 font-mono font-semibold text-foreground">{type}</span>
      <dl className="grid min-w-0 flex-1 grid-cols-1 gap-x-3 gap-y-0.5 sm:grid-cols-[auto_minmax(0,1fr)]">
        <dt className="text-foreground-muted">{t('domains.records.name')}</dt>
        <dd className="min-w-0 break-all font-mono text-foreground">{name}</dd>
        <dt className="text-foreground-muted">{t('domains.records.value')}</dt>
        <dd className="min-w-0 break-all font-mono text-foreground">
          {value}
          {note && <span className="mt-0.5 block break-words font-sans text-foreground-secondary">{note}</span>}
        </dd>
      </dl>
      <button type="button" onClick={copy} aria-label={t('domains.records.copy', { type })} className={`${rowBtn} shrink-0`}>
        {copied ? t('console.subdomains.copied') : t('console.subdomains.copy')}
      </button>
    </li>
  )
}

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
  const [checking, setChecking] = useState<string | null>(null)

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
    setChecking(id)
    const res = await fetch(`/api/ecom/domains/${id}/verify`, { method: 'POST' })
    const data = await res.json()
    if (!res.ok) showToast(data.error, 'error')
    else showToast(data.message, 'success')
    await load()
    setChecking(null)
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

  const rail = [
    { id: 'ownership', label: t('domains.rail.ownership') },
    { id: 'pointing', label: t('domains.rail.pointing') },
    { id: 'https', label: t('domains.steps.https') },
    { id: 'live', label: t('domains.steps.live') },
  ]

  return (
    <Card title={t('domains.connect.title')} action={<span className="text-xs text-foreground-secondary">{t('domains.connect.used', { used: String(used), max: String(maxDomains) })}</span>}>
      <p className="mb-3 text-sm text-foreground-secondary">
        {t(siteId ? 'domains.connect.introSite' : 'domains.connect.introStore')}
      </p>

      {!loaded && <SkeletonRows rows={2} cols={3} />}
      {domains.length > 0 && (
        <ul className="space-y-3">
          {domains.map((d, i) => (
            <Reveal as="li" key={d.id} delay={i * 0.07} y={12}>
              <div data-list-card="" className="ecom-lift rounded-2xl max-md:rounded-xl border border-border-default bg-surface p-4 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    {d.status === 'verified' ? (
                      <a href={`https://${d.domain}`} target="_blank" rel="noopener noreferrer" className="inline-flex min-w-0 items-center gap-1.5 max-md:relative max-md:hit-44 font-mono text-base text-foreground underline-offset-2 hover:underline">
                        <span className="min-w-0 break-all"><Ltr>{d.domain}</Ltr></span>
                        <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden />
                      </a>
                    ) : (
                      <span className="min-w-0 break-all font-mono text-base text-foreground"><Ltr>{d.domain}</Ltr></span>
                    )}
                    <FadeSwap id={d.status}>
                      <span className={`inline-flex max-w-full items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${STATUS_COLOR[d.status] ?? ''}`}>
                        <span className="truncate" title={STATUS_KEY[d.status] ? t(`domains.connect.status.${STATUS_KEY[d.status]}`) : d.status}>
                          {STATUS_KEY[d.status] ? t(`domains.connect.status.${STATUS_KEY[d.status]}`) : d.status}
                        </span>
                      </span>
                    </FadeSwap>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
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
                {RAIL_AT[d.status] !== undefined && <StatusRail className="mt-4" steps={rail} at={RAIL_AT[d.status]} busy={checking === d.id} />}
                {(d.status === 'pending' || d.status === 'dns-verified') && (
                  <ol className="mt-4 space-y-2">
                    {d.status === 'pending' && d.verification_token && <DnsRecord type="TXT" name={`_jeffi.${d.domain}`} value={d.verification_token} />}
                    <DnsRecord type="CNAME" name={d.domain} value={cnameTarget} note={aRecord ? t.rich('domains.connect.rootRecord', { ip: aRecord, mono }) : undefined} />
                  </ol>
                )}
                {(d.status === 'failed' || d.status === 'expired') && (
                  <div className="mt-2 text-xs text-foreground-secondary">{t('domains.connect.deleteAgain')}</div>
                )}
              </div>
            </Reveal>
          ))}
        </ul>
      )}

      {used < maxDomains && (
        <div className="mt-4 space-y-2">
          <div className="flex gap-2">
            <input
              value={newDomain}
              onChange={e => setNewDomain(e.target.value)}
              placeholder="shop.yourbrand.com"
              aria-label={t('domains.connect.inputAria')}
              className="min-w-0 flex-1 rounded-xl border border-border-default bg-surface px-3 py-2 max-md:h-control text-sm text-foreground ecom-field"
            />
            <button onClick={addDomain} disabled={busy || !newDomain} className={`${primaryBtn} ${fieldRow} ecom-sheen shrink-0`}>
              {t('domains.connect.add')}
            </button>
          </div>
          <p className="text-xs text-foreground-secondary">
            {t('domains.connect.afterAdding')}
          </p>
          <ol className="text-xs text-foreground-secondary list-decimal ps-4 space-y-1">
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
