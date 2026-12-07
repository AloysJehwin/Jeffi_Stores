'use client'

import { Dialog } from '@/components/admin/kit'
import { useHasScope } from '@/contexts/AdminScopesContext'

import { useState } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { formatNumber } from '@jeffi/i18n'
import CrmMailerPanel from './CrmMailerPanel'
import { ap } from '@/lib/shared/admin-path'

interface ChurnRisk {
  id: string
  name: string
  email: string
  score: number
  ltv: number
  daysSinceLastOrder: number | null
}

function ScoreBadge({ score }: { score: number }) {
  return (
    <span
      className={`inline-block rounded px-1.5 py-0.5 text-[11px] font-medium tabular-nums shrink-0 ml-2 ${
        score < 20 ? 'bg-red-200 text-red-700 dark:bg-red-500/30 dark:text-red-300' : 'bg-red-500/10 text-red-700 dark:text-red-400'
      }`}
    >
      {score}
    </span>
  )
}

function Row({ c, large }: { c: ChurnRisk; large?: boolean }) {
  const t = useTranslations('admin.customers')
  return (
    <Link
      href={ap(`/admin/customers/${c.id}/view`)}
      className={`flex items-center justify-between ${large ? 'text-sm py-2.5' : 'text-sm py-1'} hover:bg-surface-secondary/50 px-2 -mx-2 rounded transition-colors`}
    >
      <div className="min-w-0 flex-1">
        <p className="text-foreground truncate font-medium" title={c.name}>{c.name}</p>
        <p className="text-[10px] text-foreground-muted break-words">
          <span className="hover:underline">{c.email}</span>
          {' · '}{t('crm.churn.lifetime', { amount: formatNumber(Math.round(c.ltv)) })}
          {c.daysSinceLastOrder != null && ` · ${t('crm.churn.quiet', { n: String(c.daysSinceLastOrder) })}`}
        </p>
      </div>
      <ScoreBadge score={c.score} />
    </Link>
  )
}

export default function ChurnRisksCard({ items }: { items: ChurnRisk[] }) {
  const t = useTranslations('admin.customers')
  const canMail = useHasScope('mailer:write')
  const [open, setOpen] = useState(false)
  const preview = items.slice(0, 3)
  const hasMore = items.length > 3

  return (
    <>
      <div className="bg-surface-elevated rounded-xl border border-border-default p-4 sm:p-5">
        <div className="flex items-center justify-between gap-3 mb-4">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground">{t('crm.churn.title')}</h2>
          {hasMore && (
            <button onClick={() => setOpen(true)} className="text-xs text-accent-500 hover:text-accent-600 font-medium">
              {t('crm.common.viewAllCount', { n: items.length })}
            </button>
          )}
        </div>
        {items.length === 0 ? (
          <p className="text-sm text-foreground-muted">{t('crm.churn.empty')}</p>
        ) : (
          <div className="space-y-0.5">
            {preview.map(c => (
              <Row key={c.id} c={c} />
            ))}
            {hasMore && (
              <button
                onClick={() => setOpen(true)}
                className="w-full text-center text-xs text-foreground-muted hover:text-foreground pt-2 pb-0.5 transition-colors"
              >
                {t('crm.common.more', { n: items.length - 3 })}
              </button>
            )}
          </div>
        )}
      </div>

      <Dialog open={open} onClose={() => setOpen(false)} title={t('crm.churn.title')} description={t('crm.churn.description', { n: items.length })} size="full" zIndex="z-[300]">
              {/* Body: two columns */}
              <div className="flex flex-1 min-h-0 flex-col overflow-y-auto divide-y divide-border-default md:flex-row md:overflow-hidden md:divide-y-0 md:divide-x">
                {/* Left: customer list */}
                <div className={`flex flex-col bg-surface-secondary/30 ${canMail ? 'shrink-0 md:w-2/5' : 'flex-1'}`}>
                  <div className="px-6 pt-4 pb-2 shrink-0 border-b border-border-default">
                    <h3 className="text-sm font-semibold uppercase tracking-wide text-foreground">{t('crm.common.customers')}</h3>
                  </div>
                  <div className="overflow-y-auto flex-1 px-6 py-4 divide-y divide-border-default">
                    {items.map(c => (
                      <Row key={c.id} c={c} large />
                    ))}
                  </div>
                </div>
                {/* Right: mailer panel */}
                {canMail && (
                  <div className="flex flex-col flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-3 px-6 pt-4 pb-2 shrink-0">
                      <h3 className="text-sm font-semibold uppercase tracking-wide text-foreground">{t('crm.common.sendMessage')}</h3>
                      <Link
                        href={ap('/admin/customers?segment=dormant')}
                        className="text-xs text-accent-500 hover:text-accent-600 font-medium"
                        onClick={() => setOpen(false)}
                      >
                        {t('crm.common.viewAllInCustomers')}
                      </Link>
                    </div>
                    <div className="overflow-y-auto flex-1 px-6 pb-6">
                      <CrmMailerPanel
                        segmentKey="at_risk"
                        // i18n-ignore saved as the message title
                        segmentLabel="Churn Risk"
                        segmentName={t('crm.audience.churnRisk')}
                        recipientCount={items.length}
                        onClose={() => setOpen(false)}
                      />
                    </div>
                  </div>
                )}
              </div>
      </Dialog>
    </>
  )
}
