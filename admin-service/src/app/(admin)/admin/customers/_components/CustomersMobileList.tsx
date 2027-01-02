'use client'

import { useState } from 'react'
import { Eye } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useAp } from '@/contexts/AdminHostContext'
import MobileListCard from '@/components/admin/mobile/MobileListCard'
import MobileDetailSheet from '@/components/admin/mobile/MobileDetailSheet'
import MobileActionSheet, { type MobileAction } from '@/components/admin/mobile/MobileActionSheet'
import { EmptyState, Field, Fields, badgeCls } from '@/components/admin/kit'
import { businessLabel, businessTone, customerStatus, fullName, healthTone, inr } from './status-maps'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import Ltr from '@/components/ui/Ltr'

interface Props {
  customers: any[]
  backUrl: string
  /** Lets a customer's card be held to pick it. */
  tick?: (customer: any, card: React.ReactNode) => React.ReactNode
}

function healthBarColor(score: number | null | undefined) {
  if (score == null) return 'bg-border-default'
  if (score >= 70) return 'bg-green-500'
  if (score >= 40) return 'bg-amber-500'
  return 'bg-red-500'
}

const StatusChip = ({ c }: { c: any }) => {
  const t = useTranslations('admin.customers')
  const s = customerStatus(c, t)
  return <span className={badgeCls(s.tone)}>{s.label}</span>
}
const BizChip = ({ c, short }: { c: any; short?: boolean }) => {
  const t = useTranslations('admin.customers')
  return c.user_type === 'business' ? (
    <span className={badgeCls(businessTone(c.bp_approval_status))}>
      {short ? t('customers.biz.short') : businessLabel(c.bp_approval_status, t)}
    </span>
  ) : null
}

export default function CustomersMobileList({ customers, backUrl, tick = (_, card) => card }: Props) {
  const ap = useAp()
  const t = useTranslations('admin.customers')
  const sf = useStoreFormatters()
  const india = useStoreIsIndia()
  const ltv = (v: unknown) => (india ? inr(v) : sf.money(Number(v || 0), { fractionDigits: 0 }))
  const nameOf = (c: any) => fullName(c, t('customers.unknown'))
  const [selected, setSelected] = useState<any>(null)
  const [actionsOpen, setActionsOpen] = useState(false)

  function buildActions(customer: any): MobileAction[] {
    return [
      {
        key: 'view',
        label: t('customers.list.viewProfile'),
        icon: <Eye className="w-4 h-4" />,
        href: ap(`/admin/customers/${customer.id}/view?back=${encodeURIComponent(backUrl)}`),
      },
    ]
  }

  return (
    <div className="space-y-3">
      {customers.length === 0 ? (
        <EmptyState title={t('customers.list.empty')} />
      ) : (
        <>
          {customers.map((customer: any) => {
            const score = customer.health_score
            return tick(
              customer,
              <MobileListCard
                key={customer.id}
                ownId={customer.id}
                ariaLabel={t('customers.list.open', { name: nameOf(customer) })}
                href={ap(`/admin/customers/${customer.id}/view?back=${encodeURIComponent(backUrl)}`)}
                name={nameOf(customer)}
                onTap={() => setSelected(customer)}
                className="relative ps-5 overflow-hidden"
              >
                <span className={`absolute start-0 top-0 bottom-0 w-1 ${healthBarColor(score)}`} aria-hidden="true" />
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="text-sm font-semibold text-foreground truncate" title={nameOf(customer)}>{nameOf(customer)}</span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {score != null && (
                      <span className={`${badgeCls(healthTone(score))} font-bold tabular-nums`}>{score}</span>
                    )}
                    <BizChip c={customer} short />
                    <StatusChip c={customer} />
                  </div>
                </div>
                <p className="text-xs text-foreground-muted truncate" title={customer.email}><Ltr>{customer.email}</Ltr></p>
                {customer.tags && customer.tags.length > 0 && (
                  <div className="flex flex-wrap gap-1 mt-2">
                    {customer.tags.slice(0, 4).map((tag: string) => (
                      <span
                        key={tag}
                        className="max-w-full px-1.5 py-0.5 text-[10px] font-medium rounded bg-accent-500/10 text-accent-500 [overflow-wrap:anywhere]"
                      >
                        {tag}
                      </span>
                    ))}
                    {customer.tags.length > 4 && (
                      <span className="px-1.5 py-0.5 text-[10px] font-medium rounded bg-surface-secondary text-foreground-muted">
                        +{customer.tags.length - 4}
                      </span>
                    )}
                  </div>
                )}
                <div className="flex items-center justify-between gap-2 mt-2">
                  <span className="text-xs text-foreground-muted">
                    {t('customers.list.orderCount', { count: Number(customer.order_count), n: String(Number(customer.order_count)) })}
                  </span>
                  <span className="text-xs text-foreground-muted">
                    {t('customers.list.joinedOn', {
                      date: sf.date(customer.created_at, { day: 'numeric', month: 'numeric', year: 'numeric' }),
                    })}
                  </span>
                </div>
              </MobileListCard>
            )
          })}

          <MobileDetailSheet
            open={!!selected}
            onClose={() => setSelected(null)}
            title={selected ? nameOf(selected) : ''}
            subtitle={selected?.email}
            footer={
              <button
                type="button"
                onClick={() => setActionsOpen(true)}
                className="control-md w-full bg-accent-500 font-semibold text-white hover:bg-accent-600"
              >
                {t('customers.list.actions')}
              </button>
            }
          >
            {selected && (
              <div className="p-5 space-y-4">
                <div className="flex flex-wrap gap-2">
                  <StatusChip c={selected} />
                  <BizChip c={selected} />
                </div>
                <div className="grid grid-cols-2 gap-3 rounded-lg bg-surface-secondary p-3">
                  <Fields cols={1}>
                    <Field label={t('customers.field.totalOrders')} value={Number(selected.order_count)} />
                  </Fields>
                  <Fields cols={1}>
                    <Field label={t('customers.field.lifetimeSpend')} value={ltv(selected.lifetime_value)} />
                  </Fields>
                </div>
                <div className="border-t border-border-default pt-4">
                  <Fields>
                    <Field label={t('customers.field.phone')} value={selected.phone} />
                    <Field label={t('customers.field.health')} value={selected.health_score == null ? null : selected.health_score} />
                    <Field
                      label={t('customers.field.joined')}
                      value={sf.date(selected.created_at, {
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric',
                      })}
                    />
                    {selected.bp_company_name && <Field label={t('customers.field.company')} value={selected.bp_company_name} />}
                  </Fields>
                </div>
                {selected.tags && selected.tags.length > 0 && (
                  <div className="border-t border-border-default pt-4">
                    <p className="text-xs text-foreground-muted uppercase tracking-wide mb-1.5">{t('customers.field.tags')}</p>
                    <div className="flex flex-wrap gap-1">
                      {selected.tags.map((tag: string) => (
                        <span
                          key={tag}
                          className="max-w-full px-1.5 py-0.5 text-[10px] font-medium rounded bg-accent-500/10 text-accent-500 [overflow-wrap:anywhere]"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </MobileDetailSheet>

          <MobileActionSheet
            open={actionsOpen && !!selected}
            onClose={() => setActionsOpen(false)}
            title={selected ? nameOf(selected) : undefined}
            actions={selected ? buildActions(selected) : []}
          />
        </>
      )}
    </div>
  )
}
