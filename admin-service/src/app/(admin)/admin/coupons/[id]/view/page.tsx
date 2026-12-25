import { recordId } from '@/lib/admin/record-id'
import { notFound } from 'next/navigation'
import ShareMenu from '@/components/admin/share/ShareMenu'
import Link from 'next/link'
import { getTranslations } from 'next-intl/server'
import {
  Badge,
  Card,
  DetailHeader,
  EmptyState,
  EntityPage,
  Field,
  Fields,
  Kpi,
  StatusBadge,
  ACTIVE_STATUS,
  badgeCls,
} from '@/components/admin/kit'
import { ChangeLog } from '@/components/admin/change-log'
import { ap } from '@/lib/shared/admin-path'
import { getHost } from '@/lib/tenancy/get-host'
import { queryOne, queryMany } from '@/lib/shared/db'
import { getAdminSession } from '@/lib/auth/admin-auth'
import { getStoreFormatters } from '@/lib/i18n/store-formatters'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { moneyText } from '@/lib/orders/store-money'
import { draftsForView } from '@/lib/admin/draft-branches'
import { couponDrafts } from '@/lib/catalog/coupon-draft'
import EntityDrafts from '@/components/admin/drafts/EntityDrafts'
import { startCouponDraft } from './actions'
import { RequireWrite } from '@/contexts/AdminScopesContext'
import { Pencil } from 'lucide-react'
import { phoneIcon } from '@/components/admin/kit/phone-icon'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import Ltr from '@/components/ui/Ltr'

export const dynamic = 'force-dynamic'

interface Coupon {
  id: string
  code: string
  description: string | null
  discount_type: string
  discount_value: number
  min_purchase_amount: number | null
  max_discount_amount: number | null
  usage_limit: number | null
  usage_limit_per_user: number | null
  times_used: number
  valid_from: string | null
  valid_until: string | null
  is_active: boolean
  auto_generated: boolean
  generated_for_user_id: string | null
  generated_for_campaign: string | null
  created_at: string
}

interface UsageRow {
  id: string
  user_id: string | null
  order_id: string | null
  discount_amount: number
  created_at: string
  user_email: string | null
  user_name: string | null
  order_display_id: string | null
}

interface EligibleUser {
  user_id: string
  email: string
  first_name: string | null
  last_name: string | null
  added_at: string
  times_used: number
}

export default async function CouponViewPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ back?: string }>
}) {
  const id = recordId((await params).id)
  const { back } = await searchParams
  const host = await getHost()
  const backUrl = back && back.startsWith('/admin/coupons') ? back : '/admin/coupons'

  const coupon = await queryOne<Coupon>('SELECT * FROM coupons WHERE id = $1', [id])
  if (!coupon) notFound()

  const session = await getAdminSession()
  const me = session?.adminId ?? null
  const drafts = await draftsForView(couponDrafts, id, me)
  const myDraft = drafts.find(d => d.authorId === me)

  const isExpired = coupon.valid_until && new Date(coupon.valid_until) < new Date()
  const isPersonal = coupon.auto_generated && coupon.generated_for_user_id
  const isCampaign = coupon.auto_generated && !!coupon.generated_for_campaign && !coupon.generated_for_user_id

  const [usageRows, eligibleUsers, campaignSentCount] = await Promise.all([
    queryMany<UsageRow>(
      `
      SELECT cu.id, cu.user_id, cu.order_id, cu.discount_amount, cu.created_at,
        u.email AS user_email,
        TRIM(COALESCE(u.first_name,'') || ' ' || COALESCE(u.last_name,'')) AS user_name,
        o.order_number AS order_display_id
      FROM coupon_usage cu
      LEFT JOIN users u ON u.id = cu.user_id
      LEFT JOIN orders o ON o.id = cu.order_id
      WHERE cu.coupon_id = $1
      ORDER BY cu.created_at DESC
      LIMIT 50`,
      [id]
    ),

    isPersonal
      ? queryMany<EligibleUser>(
          `
      SELECT u.id AS user_id, u.email, u.first_name, u.last_name, c.created_at AS added_at,
        COALESCE((SELECT COUNT(*) FROM coupon_usage cu WHERE cu.coupon_id=$1 AND cu.user_id=u.id),0)::int AS times_used
      FROM coupons c JOIN users u ON u.id = c.generated_for_user_id
      WHERE c.id = $1`,
          [id]
        )
      : isCampaign
        ? queryMany<EligibleUser>(
            `
      SELECT DISTINCT u.id AS user_id, u.email, u.first_name, u.last_name, ecs.sent_at AS added_at,
        COALESCE((SELECT COUNT(*) FROM coupon_usage cu WHERE cu.coupon_id=$1 AND cu.user_id=u.id),0)::int AS times_used
      FROM email_campaigns_sent ecs
      JOIN users u ON u.id = ecs.user_id
      WHERE ecs.campaign_kind = $2
      ORDER BY ecs.sent_at DESC LIMIT 100`,
            [id, coupon.generated_for_campaign]
          )
        : queryMany<EligibleUser>(
            `
      SELECT u.id AS user_id, u.email, u.first_name, u.last_name, ceu.added_at,
        COALESCE((SELECT COUNT(*) FROM coupon_usage cu WHERE cu.coupon_id=$1 AND cu.user_id=u.id),0)::int AS times_used
      FROM coupon_eligible_users ceu
      JOIN users u ON u.id = ceu.user_id
      WHERE ceu.coupon_id = $1
      ORDER BY ceu.added_at DESC LIMIT 100`,
            [id]
          ),

    isCampaign
      ? queryOne<{ count: string }>(
          `
      SELECT COUNT(DISTINCT user_id)::text AS count FROM email_campaigns_sent WHERE campaign_kind = $1`,
          [coupon.generated_for_campaign]
        )
      : Promise.resolve(null),
  ])

  const totalDiscount = usageRows.reduce((s, r) => s + Number(r.discount_amount), 0)
  const eligibleCount = isCampaign ? parseInt(campaignSentCount?.count || '0') : eligibleUsers.length

  const t = await getTranslations('admin.commerce')
  const tc = await getTranslations('common')
  const [f, region] = await Promise.all([getStoreFormatters(), getStoreRegion()])
  const money = (n: number | string, inr = String(n)) => moneyText(n, region.currency, inr)
  const day = (d: string) => f.date(d, { day: 'numeric', month: 'short', year: 'numeric' })
  const dateTime = (d: string) =>
    f.date(d, { day: 'numeric', month: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' })
  const typeLabel =
    coupon.discount_type === 'percentage' ? t('coupons.types.percentage') : coupon.discount_type === 'fixed' ? t('coupons.types.fixed') : coupon.discount_type
  const thead = 'border-y border-border-default bg-surface-secondary/50 text-xs text-foreground-muted'
  const row = 'border-b border-border-default/60 last:border-0 hover:bg-surface-secondary/40'

  return (
    <EntityPage
      header={
        <DetailHeader
          back={{ href: ap(backUrl, host), label: t('coupons.title') }}
          title={<span className="font-mono"><Ltr>{coupon.code}</Ltr></span>}
          status={
            <>
              <StatusBadge status={String(coupon.is_active)} map={ACTIVE_STATUS} />
              {isExpired && <Badge tone="amber">{t('coupons.table.expired')}</Badge>}
              {coupon.generated_for_campaign && <Badge tone="blue">{coupon.generated_for_campaign}</Badge>}
              {drafts.length > 0 && <Badge tone="amber">{drafts.length === 1 ? t('coupons.form.draftPending') : t('coupons.view.draftsCount', { count: drafts.length })}</Badge>}
            </>
          }
          subtitle={coupon.description || undefined}
          identifiers={[{ label: t('coupons.columns.created'), value: day(coupon.created_at) }]}
          actions={
            <>
            <ShareMenu record={{ kind: 'coupon', id: coupon.id }} title={coupon.code} />
            <RequireWrite scope="coupons">
            <form action={startCouponDraft.bind(null, id)}>
              <input type="hidden" name="_back" value={backUrl} />
              <button type="submit" title={myDraft ? t('coupons.view.editMyDraft') : tc('actions.edit')} className={`control-md bg-accent-500 font-semibold text-white hover:bg-accent-600 ${phoneIcon}`}>
                <Pencil className="h-4 w-4" /> {myDraft ? t('coupons.view.editMyDraft') : tc('actions.edit')}
              </button>
            </form>
            </RequireWrite>
            </>
          }
        />
      }
      notices={drafts.length > 0 && (
        <RequireWrite scope="coupons">
          <EntityDrafts drafts={drafts} start={startCouponDraft.bind(null, id)} back={backUrl} me={me} noun={t('coupons.noun')} />
        </RequireWrite>
      )}
      kpis={
        <WidgetArea area="coupons.detail.kpis">
          <Kpi label={t('coupons.view.timesUsed')} value={`${coupon.times_used}${coupon.usage_limit ? `/${coupon.usage_limit}` : ''}`} />
          <Kpi
            label={t('coupons.view.totalDiscount')}
            value={money(totalDiscount, f.number(totalDiscount, { maximumFractionDigits: 2 }))}
          />
          <Kpi label={t('coupons.view.eligibleUsersKpi')} value={eligibleCount > 0 ? String(eligibleCount) : t('coupons.view.all')} />
          <Kpi
            label={t('coupons.columns.discount')}
            value={coupon.discount_type === 'percentage' ? `${coupon.discount_value}%` : money(coupon.discount_value)}
            highlight
          />
        </WidgetArea>
      }
      aside={
        <>
        <Card title={t('coupons.view.details')}>
          <Fields cols={1}>
            <Field label={t('coupons.columns.type')} value={<span className="capitalize">{typeLabel}</span>} />
            <Field
              label={t('coupons.columns.value')}
              value={
                coupon.discount_type === 'percentage'
                  ? t('coupons.table.percentOff', { value: coupon.discount_value })
                  : region.isIndia
                    ? t('coupons.table.rupeesOff', { value: coupon.discount_value })
                    : t('coupons.table.amountOff', { value: money(coupon.discount_value) })
              }
            />
            <Field label={t('coupons.columns.minPurchase')} value={coupon.min_purchase_amount ? money(coupon.min_purchase_amount) : null} />
            <Field label={t('coupons.view.maxDiscount')} value={coupon.max_discount_amount ? money(coupon.max_discount_amount) : null} />
            <Field label={t('coupons.view.usageLimit')} value={coupon.usage_limit ? t('coupons.view.totalLimit', { count: coupon.usage_limit }) : t('coupons.form.unlimited')} />
            <Field
              label={t('coupons.form.perUserLimit')}
              value={coupon.usage_limit_per_user ? t('coupons.view.perUser', { count: coupon.usage_limit_per_user }) : t('coupons.form.unlimited')}
            />
            <Field
              label={t('coupons.form.validFrom')}
              value={coupon.valid_from ? dateTime(coupon.valid_from) : null}
            />
            <Field
              label={t('coupons.columns.validUntil')}
              value={
                coupon.valid_until ? (
                  <span className={isExpired ? 'text-red-500' : ''}>
                    {dateTime(coupon.valid_until)}
                  </span>
                ) : null
              }
            />
            <Field label={t('coupons.view.autoGenerated')} value={coupon.auto_generated ? t('coupons.view.yes') : t('coupons.view.no')} />
            <Field label={t('coupons.columns.source')} value={coupon.generated_for_campaign || (isPersonal ? t('coupons.view.personal') : t('coupons.overview.manual'))} />
          </Fields>
        </Card>
        <ChangeLog kind="coupon" id={id} variant="compact" />
        </>
      }
      main={
        <>
          <Card title={t('coupons.view.usageHistory')} hint={t('coupons.view.redemptionCount', { count: usageRows.length })} flush>
            {usageRows.length === 0 ? (
              <EmptyState bare title={t('coupons.view.noUsage')} />
            ) : (
              <>
                {/* Mobile card list */}
                <div className="md:hidden px-4 pb-4 pt-3 space-y-3">
                  {usageRows.map(r => (
                    <div
                      key={r.id}
                      className="rounded-lg border border-border-default bg-surface-elevated p-4"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-medium text-foreground truncate" title={r.user_name || undefined}>{r.user_name || '—'}</p>
                          <p className="text-xs text-foreground-muted truncate" title={r.user_email || undefined}>{r.user_email || '—'}</p>
                        </div>
                        <p className="font-semibold tabular-nums text-green-600 dark:text-green-400 whitespace-nowrap">
                          {money(r.discount_amount, f.number(Number(r.discount_amount)))}
                        </p>
                      </div>
                      <div className="mt-3 flex items-center justify-between gap-2 text-xs text-foreground-muted">
                        {r.order_id ? (
                          <Link
                            href={ap(`/admin/orders/${r.order_id}`, host)}
                            className="font-mono text-accent-500 hover:underline"
                          >
                            #{r.order_display_id || r.order_id.slice(0, 8)}
                          </Link>
                        ) : (
                          <span>—</span>
                        )}
                        <span>{day(r.created_at)}</span>
                      </div>
                    </div>
                  ))}
                </div>
                {/* Desktop table */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className={thead}>
                        <th className="px-5 py-2.5 text-start font-medium">{t('coupons.view.user')}</th>
                        <th className="px-3 py-2.5 text-start font-medium">{t('coupons.view.order')}</th>
                        <th className="px-3 py-2.5 text-end font-medium">{t('coupons.columns.discount')}</th>
                        <th className="px-5 py-2.5 text-start font-medium">{t('coupons.view.date')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {usageRows.map(r => (
                        <tr key={r.id} className={row}>
                          <td className="px-5 py-2.5">
                            <p className="font-medium text-foreground">{r.user_name || '—'}</p>
                            <p className="text-xs text-foreground-muted">{r.user_email || '—'}</p>
                          </td>
                          <td className="px-3 py-2.5">
                            {r.order_id ? (
                              <Link
                                href={ap(`/admin/orders/${r.order_id}`, host)}
                                className="font-mono text-xs text-accent-500 hover:underline"
                              >
                                #{r.order_display_id || r.order_id.slice(0, 8)}
                              </Link>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-end font-semibold tabular-nums text-green-600 dark:text-green-400">
                            {money(r.discount_amount, f.number(Number(r.discount_amount)))}
                          </td>
                          <td className="px-5 py-2.5 text-xs text-foreground-muted">{day(r.created_at)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </Card>

          <Card
            title={isPersonal ? t('coupons.view.assignedTo') : isCampaign ? t('coupons.view.campaignRecipients') : t('coupons.eligible.title')}
            hint={
              isPersonal
                ? t('coupons.view.personalHint')
                : isCampaign
                  ? t('coupons.view.campaignHint', { count: eligibleCount })
                  : eligibleUsers.length > 0
                    ? t('coupons.view.mailerHint', { count: eligibleUsers.length })
                    : t('coupons.view.openHint')
            }
            action={
              eligibleUsers.length > 0 && (
                <span className="text-xs text-foreground-muted">
                  {t('coupons.view.userCount', { count: eligibleUsers.length })}
                </span>
              )
            }
            flush
          >
            {eligibleUsers.length === 0 && !isCampaign ? (
              <EmptyState bare title={isPersonal ? t('coupons.view.noUserAssigned') : t('coupons.view.openToAll')} />
            ) : (
              <>
                {/* Mobile card list */}
                <div className="md:hidden px-4 pb-4 pt-3 space-y-3">
                  {eligibleUsers.map(u => (
                    <div
                      key={u.user_id}
                      className="rounded-lg border border-border-default bg-surface-elevated p-4"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-medium text-foreground truncate" title={[u.first_name, u.last_name].filter(Boolean).join(' ') || undefined}>
                            {[u.first_name, u.last_name].filter(Boolean).join(' ') || '—'}
                          </p>
                          <p className="text-xs text-foreground-muted truncate" title={u.email}><Ltr>{u.email}</Ltr></p>
                        </div>
                        {u.times_used > 0 ? (
                          <span className={badgeCls('green')}>{u.times_used}×</span>
                        ) : (
                          <span className="text-xs text-foreground-muted whitespace-nowrap">{t('coupons.view.notYet')}</span>
                        )}
                      </div>
                      <p className="mt-2 text-xs text-foreground-muted">
                        {isCampaign ? t('coupons.view.sentOn', { date: day(u.added_at) }) : t('coupons.view.addedOn', { date: day(u.added_at) })}
                      </p>
                    </div>
                  ))}
                </div>
                {/* Desktop table */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className={thead}>
                        <th className="px-5 py-2.5 text-start font-medium">{t('coupons.view.user')}</th>
                        <th className="px-3 py-2.5 text-start font-medium">{isCampaign ? t('coupons.view.sentAt') : t('coupons.view.addedAt')}</th>
                        <th className="px-5 py-2.5 text-start font-medium">{t('coupons.columns.used')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {eligibleUsers.map(u => (
                        <tr key={u.user_id} className={row}>
                          <td className="px-5 py-2.5">
                            <p className="font-medium text-foreground">
                              {[u.first_name, u.last_name].filter(Boolean).join(' ') || '—'}
                            </p>
                            <p className="text-xs text-foreground-muted"><Ltr>{u.email}</Ltr></p>
                          </td>
                          <td className="px-3 py-2.5 text-xs text-foreground-muted">{day(u.added_at)}</td>
                          <td className="px-5 py-2.5">
                            {u.times_used > 0 ? (
                              <span className={badgeCls('green')}>{u.times_used}×</span>
                            ) : (
                              <span className="text-xs text-foreground-muted">{t('coupons.view.notYet')}</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </Card>
        </>
      }
    />
  )
}
