'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { CircleStop, Pause, Pencil, Play, Trash2 } from 'lucide-react'
import { Card, CopyValue, DetailHeader, Field, Fields, Kpi, count, useActionToast, type KitAction } from '@/components/admin/kit'
import { api } from '@/components/admin/kit/core'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { dateIN } from '@controller/components/admin/ecom/cells'
import type { AdminCoupon, CouponTaker } from '@controller/lib/platform-coupons/admin'
import type { CouponStatus } from '@controller/lib/platform-coupons/types'
import CouponTakers from './_components/CouponTakers'
import { API, HOME, StateBadge, useGives, useRupees, useTakenOf } from './_components/shared'

const REFUSALS = ['ended', 'taken', 'gone'] as const

/** One coupon: its link to share, its rules in words and who took it. `plans`: the names of the plans by slug. */
export default function CouponViewClient({ coupon: c, takers, link, plans }: { coupon: AdminCoupon; takers: CouponTaker[]; link: string; plans: Record<string, string> }) {
  const t = useTranslations('controller.console')
  const tm = useTranslations('controller.marketing')
  const tk = useTranslations('admin.kit')
  const tc = useTranslations('common')
  const locale = useLocale()
  const router = useRouter()
  const toast = useActionToast()
  const rupees = useRupees()
  const gives = useGives()
  const takenOf = useTakenOf()

  // i18n-keys: controller.console.coupons.problems.*
  // i18n-keys: controller.console.coupons.view.done.*
  async function change(init: Parameters<typeof api>[1], done: string, then: () => void) {
    const r = await api(`${API}/${c.id}`, init)
    if (r.ok) {
      toast.success(done)
      return then()
    }
    const why = REFUSALS.find(p => p === r.data.problem)
    if (why) toast.error(t(`coupons.problems.${why}`))
    else toast.result({ ok: false, data: r.data })
    // Somebody else changed it meanwhile.
    router.refresh()
  }
  const setStatus = (status: CouponStatus) => change({ method: 'PATCH', json: { status } }, t(`coupons.view.done.${status}`), () => router.refresh())

  const act = (a: KitAction): KitAction => ({ ...a, scope: 'marketing:write' })
  const actions = [
    c.status === 'active' && act({ key: 'pause', label: tm('campaigns.view.actions.pause'), icon: Pause, onClick: () => setStatus('paused') }),
    c.status === 'paused' && act({ key: 'resume', label: tm('campaigns.view.actions.resume'), icon: Play, onClick: () => setStatus('active') }),
    c.status !== 'ended' &&
      act({
        key: 'end',
        label: t('coupons.view.end'),
        icon: CircleStop,
        danger: true,
        confirm: { title: t('coupons.view.endTitle', { code: c.code }), message: t('coupons.view.endMessage'), confirmLabel: t('coupons.view.end'), variant: 'danger' },
        onClick: () => setStatus('ended'),
      }),
    !c.taken &&
      act({
        key: 'delete',
        label: tc('actions.delete'),
        icon: Trash2,
        danger: true,
        confirm: { title: t('coupons.view.deleteTitle', { code: c.code }), message: t('coupons.view.deleteMessage'), confirmLabel: tc('actions.delete'), variant: 'danger' },
        onClick: () => change({ method: 'DELETE' }, t('coupons.view.deleted', { code: c.code }), () => router.push(HOME)),
      }),
  ].filter((a): a is KitAction => !!a)

  return (
    <>
      <DetailHeader
        title={c.code}
        subtitle={c.name}
        status={<StateBadge state={c.state} />}
        back={{ href: HOME, label: t('coupons.title') }}
        primary={act({ label: tc('actions.edit'), icon: Pencil, href: `${HOME}/${c.id}/edit` })}
        secondary={actions}
      />
      <WidgetArea area="console.marketing.coupons.coupon.kpis">
        <Kpi key="taken" label={t('coupons.list.taken')} value={takenOf(c)} />
        <Kpi key="used" label={t('coupons.list.used')} value={count(c.used)} />
        <Kpi key="discount" label={t('coupons.list.discount')} value={rupees(c.discountInr)} />
        <Kpi key="wallet_credit" label={t('coupons.kpis.walletCredit')} value={rupees(c.creditInr)} />
      </WidgetArea>

      {/* i18n-keys: controller.console.coupons.view.hints.* */}
      <Card title={t('coupons.view.link')} hint={t(`coupons.view.hints.${c.state}`, { date: dateIN(c.startsAt, locale) })}>
        <p className="flex w-fit max-w-full items-center gap-2 rounded-lg bg-surface-secondary px-3 py-2 text-sm text-foreground">
          <span dir="ltr" className="min-w-0 break-all font-mono">{link}</span>
          <CopyValue value={link} label={tk('savedViews.copyLink')} />
        </p>
      </Card>

      <Card title={t('coupons.view.rules')}>
        <Fields cols={3}>
          <Field
            span={3}
            label={t('coupons.form.benefits')}
            value={c.benefits.map((b, i) => (
              <span key={i} className="block">
                {gives(b)}
                {b.kind === 'plan' && b.plans && <span className="text-foreground-muted"> · {t('coupons.view.onlyPlans', { plans: b.plans.map(p => plans[p] ?? p).join(', ') })}</span>}
              </span>
            ))}
          />
          <Field label={t('coupons.form.owners')} value={c.maxClaims == null ? t('coupons.view.anyNumber') : count(c.maxClaims)} />
          <Field label={t('coupons.form.firstDay')} value={c.startsAt ? dateIN(c.startsAt, locale) : t('coupons.view.atOnce')} />
          <Field label={t('coupons.form.lastDay')} value={c.endsAt ? dateIN(c.endsAt, locale) : t('coupons.view.noLastDay')} />
          <Field label={t('coupons.form.useDays')} value={c.useWithinDays ? t('coupons.view.days', { count: c.useWithinDays }) : t('coupons.view.noLimit')} />
          {/* i18n-keys: controller.console.coupons.audiences.* */}
          <Field label={t('coupons.form.audience')} value={t(`coupons.audiences.${c.audience}`)} />
          {/* i18n-keys: controller.console.coupons.regions.* */}
          <Field label={t('coupons.form.region')} value={t(`coupons.regions.${c.region}`)} />
          <Field label={t('coupons.view.offered')} value={c.offered ? t('coupons.view.offeredYes') : t('coupons.view.offeredNo')} />
          {c.emails && <Field span={2} label={t('coupons.form.emails')} value={<span className="block max-h-24 overflow-y-auto">{c.emails.join(', ')}</span>} />}
          {c.note && <Field span={3} label={t('billing.tables.note')} value={<span className="whitespace-pre-wrap">{c.note}</span>} />}
        </Fields>
      </Card>

      <CouponTakers coupon={c} takers={takers} />
    </>
  )
}
