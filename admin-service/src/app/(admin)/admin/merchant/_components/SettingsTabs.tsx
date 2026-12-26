'use client'

import { useState } from 'react'
import { DEFAULT_CURRENCY, currencySymbol } from '@jeffi/i18n'
import { useTranslations } from 'next-intl'
import { ExternalLink, Plus, Trash2 } from 'lucide-react'
import IconButton from '@/components/ui/IconButton'
import { useHasScope } from '@/contexts/AdminScopesContext'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import PreviewApply from '@/components/admin/channels/PreviewApply'
import AIEnrichButton from '@/components/admin/AIEnrichButton'
import AdminSelect from '@/components/admin/AdminSelect'
import { Badge, Empty, Section, btnGhost, btnPrimary, inputCls } from '@/components/admin/channels/ui'
import { useStoreKpiFormats } from '@admin/app/(admin)/admin/_insights/kpi-format'
import { CardTable as Table } from '@/components/admin/kit/card-table'

const ACTIONS = '/api/admin/merchant/console/actions'
const useCanEditSettings = () => useHasScope('merchant_sync:settings_write')

const SEV_TONE: Record<string, 'red' | 'amber' | 'muted'> = { CRITICAL: 'red', ERROR: 'amber' }

export function AccountView({ d }: { d: any }) {
  const { when } = useStoreKpiFormats()
  const t = useTranslations('admin.marketing')
  return (
    <div className="space-y-5 max-md:space-y-4">
      <Section title={t('merchant.account.title')}>
        {!d?.issues?.length ? (
          <Empty msg={t('merchant.account.empty')} />
        ) : (
          <ul className="space-y-2">
            {d.issues.map((i: any) => (
              <li key={i.name} className="rounded-lg border border-border-default p-3 text-sm">
                <div className="flex items-center gap-2 flex-wrap">
                  <Badge tone={SEV_TONE[i.severity] ?? 'muted'}>{i.severity}</Badge>
                  <span className="font-medium">{i.title}</span>
                </div>
                {i.detail && <p className="[overflow-wrap:anywhere] text-xs text-foreground-muted mt-1">{i.detail}</p>}
                {i.documentation_uri && (
                  <a href={i.documentation_uri} target="_blank" rel="noreferrer" className="text-xs text-accent-500 underline inline-flex items-center gap-1 mt-1">
                    {t('merchant.account.howToFix')} <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </li>
            ))}
          </ul>
        )}
      </Section>
      <Section title={t('merchant.account.programs')}>
        {!d?.programs?.length ? (
          <Empty msg={t('merchant.account.loadPrograms')} />
        ) : (
          <Table
            rows={d.programs}
            rowKey={(p: any) => p.name}
            cols={[
              { key: 'name', label: t('merchant.cols.program'), render: (p: any) => String(p.name).split('/').pop()?.replace(/-/g, ' ') },
              { key: 'state', label: t('merchant.cols.state'), render: (p: any) => <Badge tone={p.state === 'ENABLED' ? 'green' : p.state === 'NOT_ELIGIBLE' ? 'red' : 'amber'}>{p.state}</Badge> },
              {
                key: 'unmet',
                wrap: true,
                label: t('merchant.cols.stillNeeded'),
                render: (p: any) => (p.unmetRequirements ?? []).map((u: any) => u.title).join(', ') || '-',
              },
              { key: 'doc', label: '', render: (p: any) => (p.documentationUri ? <a href={p.documentationUri} target="_blank" rel="noreferrer" className="text-xs text-accent-500 underline">{t('merchant.account.help')}</a> : null) },
            ]}
          />
        )}
        <p className="text-xs text-foreground-muted mt-3">{t('merchant.account.refreshed', { date: when(d?.refreshedAt) })}</p>
      </Section>
    </div>
  )
}

const iso = (d: Date) => d.toISOString()

export function PromotionsView({ d, onChanged }: { d: any; onChanged: () => void }) {
  const { price, when } = useStoreKpiFormats()
  const t = useTranslations('admin.marketing')
  const canEdit = useCanEditSettings()
  const [creating, setCreating] = useState(false)
  const [pending, setPending] = useState<Record<string, unknown> | null>(null)
  const promotions = d?.promotions ?? []
  const promoProgram = (d?.programs ?? []).find((p: any) => /promotion/i.test(p.name))
  return (
    <Section title={t('merchant.tabs.promotions')} action={canEdit ? <IconButton icon={Plus} label={t('merchant.promotions.new')} onClick={() => setCreating(c => !c)} /> : undefined}>
      {promoProgram && promoProgram.state !== 'ENABLED' && (
        <p className="text-xs text-amber-600 mb-3">{t('merchant.promotions.programState', { state: String(promoProgram.state).toLowerCase().replace(/_/g, ' ') })}</p>
      )}
      {creating && <PromotionForm onSubmit={p => setPending(p)} />}
      {!promotions.length ? (
        <Empty msg={t('merchant.promotions.empty')} />
      ) : (
        <Table
          rows={promotions}
          rowKey={(p: any) => p.promotionId}
          cols={[
            { key: 'title', wrap: true, label: t('merchant.cols.promotion'), render: (p: any) => p.attributes?.longTitle ?? p.promotionId },
            {
              key: 'offer',
              label: t('merchant.cols.offer'),
              render: (p: any) =>
                p.attributes?.couponValueType === 'PERCENT_OFF'
                  ? t('merchant.promotions.percentOff', { percent: String(p.attributes?.percentOff) })
                  : p.attributes?.moneyOffAmount
                    ? t('merchant.promotions.amountOff', { amount: price(Number(p.attributes.moneyOffAmount.amountMicros) / 1e6) })
                    : '-',
            },
            { key: 'code', label: t('merchant.cols.code'), render: (p: any) => p.attributes?.genericRedemptionCode ?? '-' },
            { key: 'from', label: t('merchant.cols.starts'), render: (p: any) => when(p.attributes?.promotionEffectiveTimePeriod?.startTime) },
            { key: 'to', label: t('merchant.cols.ends'), render: (p: any) => when(p.attributes?.promotionEffectiveTimePeriod?.endTime) },
            {
              key: 'status',
              label: t('merchant.cols.status'),
              render: (p: any) =>
                (p.promotionStatus?.destinationStatuses ?? []).map((s: any) => (
                  <Badge key={s.reportingContext} tone={s.status === 'LIVE' ? 'green' : s.status === 'REJECTED' ? 'red' : 'amber'}>
                    {s.status}
                  </Badge>
                )),
            },
            ...(canEdit
              ? [
                  {
                    key: 'end',
                    label: '',
                    render: (p: any) =>
                      new Date(p.attributes?.promotionEffectiveTimePeriod?.endTime ?? 0) > new Date() ? (
                        <button type="button" className="text-xs text-red-500 underline" onClick={() => setPending({ action: 'promotion.end', promotionId: p.promotionId })}>
                          {t('merchant.promotions.endNow')}
                        </button>
                      ) : null,
                  },
                ]
              : []),
          ]}
        />
      )}
      {pending && (
        <PreviewApply
          writeScope="merchant_sync:write"
          endpoint={ACTIONS}
          payload={pending}
          onClose={() => setPending(null)}
          onDone={() => {
            setCreating(false)
            onChanged()
          }}
        />
      )}
    </Section>
  )
}

function PromotionForm({ onSubmit }: { onSubmit: (p: Record<string, unknown>) => void }) {
  const t = useTranslations('admin.marketing')
  const sign = currencySymbol(useStoreConfig().region?.currency || DEFAULT_CURRENCY)
  const [f, setF] = useState({ title: '', kind: 'PERCENT_OFF', value: '10', code: '', minimumPurchase: '', days: '7' })
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF(s => ({ ...s, [k]: e.target.value }))
  return (
    <div className="rounded-lg border border-border-default p-3 mb-4 grid grid-cols-1 gap-3 md:grid-cols-3">
      <label className="text-xs text-foreground-muted md:col-span-3">
        <span className="block">{t('merchant.promotionForm.title')}</span>
        <AIEnrichButton
          fieldLabel="Google promotion title"
          value={f.title}
          onChange={v => setF(s => ({ ...s, title: v }))}
          scope="merchant_sync:write"
          maxLength={60}
          write
          context={`Promotion title shown on Google Shopping: ${f.kind === 'PERCENT_OFF' ? `${f.value}% off` : `${sign}${f.value} off`}${f.minimumPurchase ? ` on orders over ${sign}${f.minimumPurchase}` : ''}${f.code ? `, code ${f.code}` : ''}. State the offer exactly; no exaggeration.`}
        >
          <input className={`${inputCls} pe-8`} maxLength={60} value={f.title} onChange={set('title')} placeholder={t('merchant.promotionForm.titlePlaceholder')} />
        </AIEnrichButton>
      </label>
      <label className="text-xs text-foreground-muted">
        <span className="block">{t('merchant.promotionForm.discount')}</span>
        <AdminSelect md
          className="w-full"
          ariaLabel={t('merchant.promotionForm.discount')}
          value={f.kind}
          onChange={v => setF(s => ({ ...s, kind: v }))}
          options={[
            { value: 'PERCENT_OFF', label: t('merchant.promotionForm.percentOff') },
            { value: 'MONEY_OFF', label: t('merchant.promotionForm.amountOff') },
          ]}
        />
      </label>
      <label className="text-xs text-foreground-muted">
        <span className="block">{t('merchant.promotionForm.value')}</span>
        <input className={inputCls} type="number" min={1} value={f.value} onChange={set('value')} />
      </label>
      <label className="text-xs text-foreground-muted">
        <span className="block">{t('merchant.promotionForm.code')}
        {/* i18n-ignore */}</span>
        <input className={inputCls} value={f.code} onChange={set('code')} placeholder="SAVE10" />
      </label>
      <label className="text-xs text-foreground-muted">
        <span className="block">{t('merchant.promotionForm.minimumOrder')}</span>
        <input className={inputCls} type="number" min={0} value={f.minimumPurchase} onChange={set('minimumPurchase')} />
      </label>
      <label className="text-xs text-foreground-muted">
        <span className="block">{t('merchant.promotionForm.runsFor')}</span>
        <input className={inputCls} type="number" min={1} max={183} value={f.days} onChange={set('days')} />
      </label>
      <div className="flex items-end">
        <button
          type="button"
          className={btnPrimary}
          disabled={!f.title.trim()}
          onClick={() => {
            const start = new Date()
            const end = new Date(start.getTime() + Number(f.days) * 86_400_000)
            onSubmit({
              action: 'promotion.create',
              promotionId: `jeffi_${start.getTime().toString(36)}`,
              title: f.title.trim(),
              kind: f.kind,
              value: Number(f.value),
              code: f.code.trim() || null,
              minimumPurchase: f.minimumPurchase ? Number(f.minimumPurchase) : null,
              start: iso(start),
              end: iso(end),
            })
          }}
        >
          {t('merchant.promotionForm.preview')}
        </button>
      </div>
    </div>
  )
}

interface ServiceRow {
  name: string
  flatRate: number
  minHandlingDays: number
  maxHandlingDays: number
  minTransitDays: number
  maxTransitDays: number
  active: boolean
}

function servicesFrom(shipping: any): ServiceRow[] {
  return (shipping?.services ?? []).map((s: any) => ({
    name: s.serviceName,
    flatRate: s.rateGroups?.[0]?.singleValue?.flatRate?.amountMicros != null ? Number(s.rateGroups[0].singleValue.flatRate.amountMicros) / 1e6 : 0,
    minHandlingDays: s.deliveryTime?.minHandlingDays ?? 0,
    maxHandlingDays: s.deliveryTime?.maxHandlingDays ?? 1,
    minTransitDays: s.deliveryTime?.minTransitDays ?? 2,
    maxTransitDays: s.deliveryTime?.maxTransitDays ?? 5,
    active: s.active !== false,
  }))
}

export function ShippingView({ d, onChanged }: { d: any; onChanged: () => void }) {
  const { price, when } = useStoreKpiFormats()
  const t = useTranslations('admin.marketing')
  const canEdit = useCanEditSettings()
  const [rows, setRows] = useState<ServiceRow[]>(() => servicesFrom(d?.shipping))
  const [pending, setPending] = useState<Record<string, unknown> | null>(null)
  const [policy, setPolicy] = useState({ label: 'Standard returns', days: '7', uri: '', freeReturns: true, fee: '0' })
  const num = (i: number, k: keyof ServiceRow) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setRows(r => r.map((x, j) => (j === i ? { ...x, [k]: k === 'name' ? e.target.value : Number(e.target.value) } : x)))
  const complexRates = (d?.shipping?.services ?? []).some((s: any) => s.rateGroups?.length && !s.rateGroups[0]?.singleValue?.flatRate)
  return (
    <div className="space-y-5 max-md:space-y-4">
      <Section title={t('merchant.shipping.title')}>
        {complexRates && (
          <p className="text-xs text-amber-600 mb-3">{t('merchant.shipping.complexRates')}</p>
        )}
        {!rows.length && <Empty msg={t('merchant.shipping.empty')} />}
        <div className="space-y-2">
          {rows.map((r, i) => (
            <div key={i} className="grid gap-2 grid-cols-2 md:grid-cols-4 xl:grid-cols-8 items-end rounded-lg border border-border-default p-2">
              <label className="text-xs text-foreground-muted md:col-span-2">
                <span className="block">{t('merchant.shipping.service')}</span>
                <input className={inputCls} value={r.name} disabled={!canEdit} onChange={num(i, 'name')} />
              </label>
              <label className="text-xs text-foreground-muted">
                <span className="block">{t('merchant.shipping.flatRate')}</span>
                <input className={inputCls} type="number" min={0} value={r.flatRate} disabled={!canEdit} onChange={num(i, 'flatRate')} />
              </label>
              {(['minHandlingDays', 'maxHandlingDays', 'minTransitDays', 'maxTransitDays'] as const).map(k => (
                <label key={k} className="text-xs text-foreground-muted">
                  <span className="block">{/* i18n-keys: admin.marketing.merchant.shipping.days.* */}
                  {t(`merchant.shipping.days.${k}`)}</span>
                  <input className={inputCls} type="number" min={0} value={r[k]} disabled={!canEdit} onChange={num(i, k)} />
                </label>
              ))}
              <label className="flex h-control items-center gap-1 text-xs">
                <input type="checkbox" checked={r.active} disabled={!canEdit} onChange={e => setRows(x => x.map((y, j) => (j === i ? { ...y, active: e.target.checked } : y)))} /> {t('merchant.shipping.on')}
              </label>
            </div>
          ))}
        </div>
        {canEdit && (
          <div className="flex flex-wrap gap-2 justify-end mt-3">
            <button
              type="button"
              className={btnGhost}
              onClick={() => setRows(r => [...r, { name: 'Standard', flatRate: 0, minHandlingDays: 0, maxHandlingDays: 1, minTransitDays: 2, maxTransitDays: 5, active: true }])}
            >
              <Plus className="w-4 h-4" /> {t('merchant.shipping.addService')}
            </button>
            <button type="button" className={btnPrimary} disabled={!rows.length} onClick={() => setPending({ action: 'shipping.save', services: rows })}>
              {t('merchant.shipping.previewChanges')}
            </button>
          </div>
        )}
      </Section>
      <Section title={t('merchant.shipping.returnPolicies')}>
        {!d?.returnPolicies?.length ? (
          <Empty msg={t('merchant.shipping.noPolicy')} />
        ) : (
          <Table
            rows={d.returnPolicies}
            rowKey={(p: any) => p.name}
            cols={[
              { key: 'label', wrap: true, label: t('merchant.cols.policy'), render: (p: any) => p.label ?? p.returnPolicyId },
              { key: 'days', label: t('merchant.cols.window'), render: (p: any) => (p.policy?.days ? t('merchant.shipping.daysWindow', { days: String(p.policy.days) }) : String(p.policy?.type ?? '-').toLowerCase().replace(/_/g, ' ')) },
              { key: 'fee', label: t('merchant.cols.returnShipping'), render: (p: any) => (p.returnShippingFee?.type === 'FREE' ? t('merchant.shipping.free') : price(Number(p.returnShippingFee?.fixedFee?.amountMicros ?? 0) / 1e6)) },
              { key: 'uri', label: t('merchant.cols.page'), render: (p: any) => (p.returnPolicyUri ? <a href={p.returnPolicyUri} className="text-xs underline" target="_blank" rel="noreferrer">{t('merchant.shipping.open')}</a> : '-') },
              ...(canEdit
                ? [
                    {
                      key: 'del',
                      label: '',
                      render: (p: any) => (
                        <IconButton icon={Trash2} label={t('merchant.shipping.deletePolicy')} variant="danger" size="sm" onClick={() => setPending({ action: 'returns.delete', name: p.name })} />
                      ),
                    },
                  ]
                : []),
            ]}
          />
        )}
        {canEdit && (
          <div className="grid gap-2 grid-cols-1 md:grid-cols-2 xl:grid-cols-5 items-end mt-4 rounded-lg border border-border-default p-3">
            <label className="text-xs text-foreground-muted">
              <span className="block">{t('merchant.shipping.label')}</span>
              <input className={inputCls} value={policy.label} onChange={e => setPolicy(p => ({ ...p, label: e.target.value }))} />
            </label>
            <label className="text-xs text-foreground-muted">
              <span className="block">{t('merchant.shipping.daysToReturn')}</span>
              <input className={inputCls} type="number" min={1} value={policy.days} onChange={e => setPolicy(p => ({ ...p, days: e.target.value }))} />
            </label>
            <label className="text-xs text-foreground-muted col-span-full xl:col-span-2">
              <span className="block">{t('merchant.shipping.returnsUrl')}
              {/* i18n-ignore */}</span>
              <input className={inputCls} value={policy.uri} onChange={e => setPolicy(p => ({ ...p, uri: e.target.value }))} placeholder="https://yourstore.in/returns" />
            </label>
            <label className="flex h-control items-center gap-1 text-xs">
              <input type="checkbox" checked={policy.freeReturns} onChange={e => setPolicy(p => ({ ...p, freeReturns: e.target.checked }))} /> {t('merchant.shipping.freeReturns')}
            </label>
            <div className="col-span-full flex justify-end">
              <button
                type="button"
                className={btnPrimary}
                disabled={!policy.uri}
                onClick={() =>
                  setPending({ action: 'returns.create', label: policy.label, days: Number(policy.days), uri: policy.uri, freeReturns: policy.freeReturns, fee: policy.freeReturns ? null : Number(policy.fee) })
                }
              >
                {t('merchant.shipping.previewPolicy')}
              </button>
            </div>
          </div>
        )}
        <p className="text-xs text-foreground-muted mt-3">{t('merchant.account.refreshed', { date: when(d?.refreshedAt) })}</p>
      </Section>
      {pending && <PreviewApply writeScope="merchant_sync:write" endpoint={ACTIONS} payload={pending} onClose={() => setPending(null)} onDone={onChanged} />}
    </div>
  )
}
