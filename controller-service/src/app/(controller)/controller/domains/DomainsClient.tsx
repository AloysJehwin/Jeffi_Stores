'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { createFormatters } from '@jeffi/i18n'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { api, Badge, btnPrimary, inputCls, Kpi, Section, Table, type Col } from '@/components/admin/kit/core'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import type { Tone } from '@/components/admin/kit/tones'
import { useActionToast } from '@/components/admin/kit/toast'
import type { AdminDomainRow } from '@controller/lib/domains/admin'
import type { DomainPricingSettings } from '@controller/lib/domains/pricing'
import DomainsSkeleton from './DomainsSkeleton'
import { whenIn } from '../_components/console-text'
import Ltr from '@/components/ui/Ltr'

type View = { domains: AdminDomainRow[]; settings: DomainPricingSettings; defaults: DomainPricingSettings; live: boolean; usdInr: number }

const inr = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`
const usd = (n: number) => `$${n.toFixed(2)}`
const LIVE = ['active', 'configuring']
const TONE: Record<string, Tone> = { active: 'green', configuring: 'blue', registering: 'blue', requested: 'amber', failed: 'red', cancelled: 'muted', expired: 'red' }
const RENEWAL_TONE: Record<string, Tone> = { done: 'green', renewing: 'blue', due: 'amber', off: 'muted', lapsed: 'red' }

/** Ecom Store → Domains: every bought domain and the margin setting. */
// i18n-keys: controller.console.domains.status.*
// i18n-keys: controller.console.domains.renewalStatus.*
export default function DomainsClient() {
  const t = useTranslations('controller.console')
  const fmt = createFormatters(useLocale())
  const canWrite = useCanWrite('ecom_billing:write')
  const toast = useActionToast()
  const [view, setView] = useState<View | null>(null)
  const [form, setForm] = useState({ marginPct: 25, renewLeadDays: 30, renewCutoffDays: 3, tlds: '' })
  const [saving, setSaving] = useState(false)

  const load = (v: View) => {
    setView(v)
    setForm({ marginPct: v.settings.marginPct, renewLeadDays: v.settings.renewLeadDays, renewCutoffDays: v.settings.renewCutoffDays, tlds: v.settings.tlds.join(', ') })
  }
  useEffect(() => {
    api<View>('/api/admin/ecom/domains').then(({ ok, data }) => ok && load(data))
  }, [])

  const stats = useMemo(() => {
    const rows = view?.domains ?? []
    const live = rows.filter(r => LIVE.includes(r.status))
    const yearInr = live.reduce((a, r) => a + (r.renewal?.priceInr ?? r.priceInr), 0)
    const yearCostInr = live.reduce((a, r) => a + (r.renewal?.costUsd ?? r.costUsd) * r.usdInr, 0)
    const atRisk = live.filter(r => r.renewal && ['due', 'lapsed'].includes(r.renewal.status) && (r.renewal.status === 'lapsed' || r.renewal.attempts > 0)).length
    return { live: live.length, yearInr, yearCostInr, atRisk, failed: rows.filter(r => r.status === 'failed').length }
  }, [view])

  if (!view) return <DomainsSkeleton />

  async function save() {
    setSaving(true)
    const { ok, data } = await api<{ settings: DomainPricingSettings }>('/api/admin/ecom/domains', {
      method: 'PUT',
      json: { marginPct: Number(form.marginPct), renewLeadDays: Number(form.renewLeadDays), renewCutoffDays: Number(form.renewCutoffDays), tlds: form.tlds.split(/[\s,]+/).filter(Boolean) },
    })
    setSaving(false)
    if (!ok) return toast.error(data.error || t('domains.saveError'))
    load({ ...view!, settings: data.settings })
    toast.success(t('domains.saved'))
  }

  const cols: Col<AdminDomainRow>[] = [
    { key: 'domain', label: t('domains.columns.domain'), render: r => <span className="font-mono"><Ltr>{r.domain}</Ltr></span>, sort: r => r.domain },
    {
      key: 'store',
      label: t('domains.columns.store'),
      render: r => (
        <Link href={`/tenants/${r.tenantId}`} className="hover:underline max-md:relative max-md:hit-44">
          {r.storeName || r.slug}
        </Link>
      ),
      sort: r => r.slug,
    },
    {
      key: 'status',
      label: t('domains.columns.status'),
      render: r => (
        <span title={r.lastError ?? undefined}>
          <Badge tone={TONE[r.status] ?? 'muted'}>{r.status === 'configuring' ? t('domains.settingUp', { step: String(r.step) }) : t.has(`domains.status.${r.status}`) ? t(`domains.status.${r.status}`) : r.status}</Badge>
          {!r.contactVerified && r.status === 'active' && <span className="ms-1 text-xs text-foreground-muted">{t('domains.emailUnconfirmed')}</span>}
        </span>
      ),
      sort: r => r.status,
    },
    { key: 'registered', label: t('domains.columns.registered'), render: r => whenIn(fmt, r.registeredAt), sort: r => r.registeredAt ?? '' },
    { key: 'expires', label: t('domains.columns.expires'), render: r => whenIn(fmt, r.expiresAt), sort: r => r.expiresAt ?? '' },
    {
      key: 'renewal',
      label: t('domains.columns.renewal'),
      render: r =>
        r.renewal ? (
          <span title={r.renewal.lastError ?? undefined}>
            <Badge tone={RENEWAL_TONE[r.renewal.status] ?? 'muted'}>{t.has(`domains.renewalStatus.${r.renewal.status}`) ? t(`domains.renewalStatus.${r.renewal.status}`) : r.renewal.status}</Badge>
            {r.renewal.attempts > 0 && r.renewal.status === 'due' && <span className="ms-1 text-xs text-foreground-muted">{t('domains.tries', { count: r.renewal.attempts })}</span>}
          </span>
        ) : r.expiresAt && LIVE.includes(r.status) ? (
          <span className="text-xs text-foreground-muted">{t('domains.opens', { when: whenIn(fmt, new Date(new Date(r.expiresAt).getTime() - view.settings.renewLeadDays * 86400_000).toISOString()) })}</span>
        ) : (
          '-'
        ),
    },
    { key: 'auto', label: t('domains.columns.autoRenew'), render: r => (r.autoRenew ? t('domains.on') : t('domains.off')) },
    { key: 'cost', label: t('domains.columns.awsCost'), num: true, render: r => <span title={t('domains.costTitle', { usd: usd(r.costUsd), rate: String(r.usdInr) })}>{inr(r.costUsd * r.usdInr)}</span>, sort: r => r.costUsd * r.usdInr },
    { key: 'price', label: t('domains.columns.charged'), num: true, render: r => (r.refundedInr ? <span className="line-through text-foreground-muted">{inr(r.priceInr)}</span> : inr(r.priceInr)), sort: r => r.priceInr },
    {
      key: 'margin',
      label: t('domains.columns.margin'),
      num: true,
      render: r => (r.refundedInr || !['active', 'configuring', 'expired', 'registering'].includes(r.status) ? '-' : `${inr(r.priceInr - r.costUsd * r.usdInr + r.renewedInr - r.renewedCostUsd * r.usdInr)} (${Math.round(r.margin * 100)}%)`),
      sort: r => r.priceInr - r.costUsd * r.usdInr,
    },
  ]

  const margin = Number(form.marginPct) || 0
  return (
    <div className="space-y-4 min-w-0">
      {!view.live && <p className="text-xs text-foreground-muted">{t('domains.fakeRegistrar')}</p>}
      <WidgetArea area="console.domains.kpis">
        <Kpi key="live" label={t('domains.kpi.live')} value={String(stats.live)} sub={stats.failed ? t('domains.kpi.failedRefunded', { count: stats.failed }) : undefined} />
        <Kpi key="yearly_revenue" label={t('domains.kpi.yearlyRevenue')} value={inr(stats.yearInr)} sub={t('domains.kpi.nextRenewals')} />
        <Kpi key="yearly_cost" label={t('domains.kpi.yearlyCost')} value={inr(stats.yearCostInr)} sub={t('domains.kpi.margin', { amount: inr(stats.yearInr - stats.yearCostInr) })} />
        <Kpi key="at_risk" label={t('domains.kpi.atRisk')} value={String(stats.atRisk)} sub={t('domains.kpi.walletShort')} highlight={stats.atRisk > 0} />
      </WidgetArea>

      <Section title={t('domains.bought')}>
        <Table rows={view.domains} cols={cols} rowKey={r => r.id} empty={t('domains.noneBought')} noun={t('domains.noun')} />
      </Section>

      <Section title={t('domains.pricing')}>
        <div className="space-y-4">
          <p className="text-xs text-foreground-muted">{t('domains.pricingHelp')}</p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <label className="flex flex-col justify-end text-sm">
              <span className="text-foreground-secondary">{t('domains.form.margin')}</span>
              <input type="number" min={0} max={500} value={form.marginPct} disabled={!canWrite} onChange={e => setForm(f => ({ ...f, marginPct: Number(e.target.value) }))} className={`${inputCls} mt-1`} />
            </label>
            <label className="flex flex-col justify-end text-sm">
              <span className="text-foreground-secondary">{t('domains.form.window')}</span>
              <input type="number" min={7} max={60} value={form.renewLeadDays} disabled={!canWrite} onChange={e => setForm(f => ({ ...f, renewLeadDays: Number(e.target.value) }))} className={`${inputCls} mt-1`} />
            </label>
            <label className="flex flex-col justify-end text-sm">
              <span className="text-foreground-secondary">{t('domains.form.giveUp')}</span>
              <input type="number" min={1} max={30} value={form.renewCutoffDays} disabled={!canWrite} onChange={e => setForm(f => ({ ...f, renewCutoffDays: Number(e.target.value) }))} className={`${inputCls} mt-1`} />
            </label>
            <label className="text-sm sm:col-span-3">
              <span className="block text-foreground-secondary">{t('domains.form.tlds')}</span>
              <input value={form.tlds} disabled={!canWrite} onChange={e => setForm(f => ({ ...f, tlds: e.target.value }))} className={`${inputCls} mt-1 font-mono`} />
            </label>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border-default pt-3">
            <p className="text-sm text-foreground">
              {t.rich(margin !== view.settings.marginPct ? 'domains.exampleNow' : 'domains.example', {
                b: chunks => <span className="font-semibold">{chunks}</span>,
                muted: chunks => <span className="text-foreground-muted">{chunks}</span>,
                price: inr(Math.ceil(15 * view.usdInr * (1 + margin / 100))),
                margin: String(margin),
                rate: String(view.usdInr),
                current: String(view.settings.marginPct),
              })}
            </p>
            {canWrite && (
              <button type="button" onClick={save} disabled={saving} className={btnPrimary}>
                {saving ? t('domains.saving') : t('domains.save')}
              </button>
            )}
          </div>
        </div>
      </Section>
    </div>
  )
}
