'use client'

import { Dialog } from '@/components/admin/kit'
import { useHasScope } from '@/contexts/AdminScopesContext'

import { useState } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import CrmMailerPanel from './CrmMailerPanel'
import { ap } from '@/lib/shared/admin-path'

interface DropEntry {
  id: string
  name: string
  email: string
  score: number
  delta: number
}

function Row({ c, large }: { c: DropEntry; large?: boolean }) {
  const t = useTranslations('admin.customers')
  return (
    <Link
      href={ap(`/admin/customers/${c.id}/view`)}
      className={`flex items-center justify-between text-sm ${large ? 'py-2.5' : 'py-1'} hover:bg-surface-secondary/50 px-2 -mx-2 rounded transition-colors`}
    >
      <div className="min-w-0 flex-1">
        <p className="text-foreground truncate font-medium" title={c.name}>{c.name}</p>
        <p className="text-[10px] text-foreground-muted break-words">
          <span className="hover:underline">{c.email}</span>
          {' · '}{t('crm.drops.nowAt', { score: c.score })}
        </p>
      </div>
      <span className="inline-block px-1.5 py-0.5 text-[11px] font-medium tabular-nums rounded bg-red-500/10 text-red-700 dark:text-red-400 shrink-0 ml-2">
        ▼ {Math.abs(c.delta)}
      </span>
    </Link>
  )
}

export default function BiggestDropsCard({ items }: { items: DropEntry[] }) {
  const t = useTranslations('admin.customers')
  const canMail = useHasScope('mailer:write')
  const [open, setOpen] = useState(false)
  const preview = items.slice(0, 3)
  const hasMore = items.length > 3

  return (
    <>
      <div className="bg-surface-elevated rounded-xl border border-border-default p-4 sm:p-5">
        <div className="flex items-center justify-between gap-3 mb-4">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground">{t('crm.drops.title')}</h2>
          {hasMore && (
            <button onClick={() => setOpen(true)} className="text-xs text-accent-500 hover:text-accent-600 font-medium">
              {t('crm.common.viewAllCount', { n: items.length })}
            </button>
          )}
        </div>
        {items.length === 0 ? (
          <p className="text-sm text-foreground-muted">{t('crm.drops.empty')}</p>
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

      <Dialog open={open} onClose={() => setOpen(false)} title={t('crm.drops.title')} description={t('crm.drops.description', { n: items.length })} size="full" zIndex="z-[300]">
              <div className="flex flex-1 min-h-0 flex-col overflow-y-auto divide-y divide-border-default md:flex-row md:overflow-hidden md:divide-y-0 md:divide-x">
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
                {canMail && (
                  <div className="flex flex-col flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-3 px-6 pt-4 pb-2 shrink-0">
                      <h3 className="text-sm font-semibold uppercase tracking-wide text-foreground">{t('crm.common.sendMessage')}</h3>
                      <Link
                        href={ap('/admin/customers?segment=at_risk')}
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
                        segmentLabel="Biggest Drops"
                        segmentName={t('crm.audience.biggestDrops')}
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
