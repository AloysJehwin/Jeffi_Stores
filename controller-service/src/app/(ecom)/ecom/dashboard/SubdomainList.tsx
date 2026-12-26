'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { motion, useReducedMotion } from 'motion/react'
import { Stagger, StaggerItem } from '../_ui/motion'
import Ltr from '@/components/ui/Ltr'
import { useIndiaStore } from '@controller/components/ecom/StoreRegion'

interface SubdomainEntry {
  label: string
  url: string
  available: boolean
  /** Why it isn't live yet; with `upgrade`, it links to Plan & servers, where the plan changes. */
  note?: string
  upgrade?: boolean
}

function CopyButton({ text }: { text: string }) {
  const t = useTranslations('controller.ecom')
  const [copied, setCopied] = useState(false)
  function copy() {
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    })
  }
  return (
    <button
      type="button"
      onClick={copy}
      className="ecom-focus inline-flex h-control flex-shrink-0 items-center rounded-full border border-border-default px-3 text-xs text-foreground-secondary transition-colors hover:bg-surface-secondary"
    >
      {copied ? t('console.subdomains.copied') : t('console.subdomains.copy')}
    </button>
  )
}

// Hosts per plan tier, as provisioning creates them (lib/provisioning/steps.ts tenantHostnames).
const GROW = ['growth', 'pro', 'enterprise']
const PRO = ['pro', 'enterprise']

export default function SubdomainList({ slug, plan, rdsReady }: { slug: string; plan: string | null; rdsReady: boolean }) {
  const t = useTranslations('controller.ecom')
  const reduce = useReducedMotion()
  const india = useIndiaStore()
  const p = plan ?? 'basic'
  // The store's own hosts (storefront, admin, its invoice portal) come up with the store.
  const store = (label: string, url: string): SubdomainEntry => ({ label, url, available: rdsReady, note: rdsReady ? undefined : t('console.subdomains.availableAfterSetup') })
  const tier = (label: string, url: string, tiers: string[], note: string): SubdomainEntry =>
    tiers.includes(p) ? store(label, url) : { label, url, available: false, note, upgrade: true }

  const subdomains: SubdomainEntry[] = [
    store(t('console.subdomains.storefront'), `${slug}.jeffistores.in`),
    store(t('console.subdomains.adminPanel'), `admin-${slug}.jeffistores.in`),
    store(india ? t('console.subdomains.gstInvoices') : t('domains.hosts.invoices'), `invoice-${slug}.jeffistores.in`),
    tier(t('console.subdomains.purchaseOrders'), `purchaseorder-${slug}.jeffistores.in`, GROW, t('console.subdomains.growAndAbove')),
    tier(t('console.subdomains.quotations'), `quotation-${slug}.jeffistores.in`, GROW, t('console.subdomains.growAndAbove')),
    tier(t('console.subdomains.reviewForms'), `forms-${slug}.jeffistores.in`, GROW, t('console.subdomains.growAndAbove')),
    tier(t('console.subdomains.b2bPortal'), `${slug}.business.jeffistores.in`, PRO, t('console.subdomains.proAndAbove')),
  ]

  const live = subdomains.filter(s => s.available).length
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3 text-xs text-foreground-secondary">
        <span className="shrink-0">{t('domains.liveCount', { live: String(live), total: String(subdomains.length) })}</span>
        <span aria-hidden className="org-sand h-1.5 min-w-0 flex-1 overflow-hidden rounded-full">
          <motion.span
            className="block h-full origin-left rtl:origin-right rounded-full"
            style={{ background: 'linear-gradient(calc(90deg * var(--forward, 1)), var(--org-burgundy), var(--org-gold))', width: `${(live / subdomains.length) * 100}%` }}
            initial={reduce ? false : { scaleX: 0 }}
            animate={{ scaleX: 1 }}
            transition={{ duration: 0.8, ease: [0.2, 0.7, 0.2, 1] }}
          />
        </span>
      </div>
      <Stagger as="ul" className="space-y-2">
        {subdomains.map((s, i) => (
          <StaggerItem
            as="li"
            listCard
            key={s.url}
            className={`flex flex-col gap-1.5 px-4 py-2.5 rounded-xl border text-sm sm:flex-row sm:items-center sm:justify-between sm:gap-3 ${s.available ? 'border-border-default bg-surface' : 'org-frame border-border-default/60'}`}
          >
            <div className="flex items-start gap-3 min-w-0 sm:items-center">
              <span aria-hidden className={`mt-1.5 flex-shrink-0 sm:mt-0 ${!s.available ? 'h-2 w-2 rounded-full border border-border-secondary' : i === 0 ? 'ecom-live-dot' : 'org-burgundy-bg h-2 w-2 rounded-full'}`} />
              <div className="flex min-w-0 flex-col gap-0.5 sm:flex-row sm:items-center sm:gap-3">
                <span className="text-foreground-secondary text-xs font-medium break-words sm:w-28 sm:flex-shrink-0">{s.label}</span>
                {s.available ? (
                  <a href={`https://${s.url}`} target="_blank" rel="noopener noreferrer" className="min-w-0 break-all font-mono text-xs text-foreground underline-offset-2 hover:underline max-md:inline-flex max-md:min-h-11 max-md:items-center"><Ltr>{s.url}</Ltr></a>
                ) : (
                  <span className="min-w-0 break-all font-mono text-xs text-foreground-secondary"><Ltr>{s.url}</Ltr></span>
                )}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 ps-5 sm:ps-0 sm:flex-shrink-0 sm:justify-end">
              {s.note &&
                (s.upgrade ? (
                  <Link href="/dashboard/compute" className="max-md:inline-flex max-md:min-h-11 max-md:items-center text-xs text-foreground-secondary underline underline-offset-2 hover:text-foreground">
                    {s.note}
                  </Link>
                ) : (
                  <span className="text-xs text-foreground-secondary">{s.note}</span>
                ))}
              {s.available && <CopyButton text={`https://${s.url}`} />}
            </div>
          </StaggerItem>
        ))}
      </Stagger>
    </div>
  )
}
