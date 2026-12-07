'use client'

import { useEffect, useMemo, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Plus } from 'lucide-react'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { Badge, Empty, TabAction, Tabs, api, btnGhost, btnPrimary, inputCls } from '@/components/admin/kit/core'
import { useActionToast } from '@/components/admin/kit/toast'
import { AI_CAPABILITY_LABEL } from '@/lib/ai/feature-labels'
import AdminSelect from '@/components/admin/AdminSelect'
import { LoadingTable } from '@/components/admin/kit/skeleton'
import { AI_PRICE_COLUMNS, AI_PRICE_NUMERIC } from './columns'
import MarginCard from '../MarginCard'

const ctl = `${inputCls} h-control py-0`

type Row = {
  id: string
  capability: string
  provider: string
  model: string
  unit_type: string
  cost_inr: number
  price_inr: number
  active: boolean
  updated_at: string
}
type Cap = 'all' | 'text' | 'embed' | 'vision' | 'image' | 'video' | 'audio'

const CAPS: Cap[] = ['all', 'text', 'embed', 'vision', 'image', 'video', 'audio']
const UNITS = ['token_1k_in', 'token_1k_out', 'image', 'video_second', 'call', 'audio_minute', 'tts_1k_chars']
const COLUMN_KEY: Record<string, string> = {
  Capability: 'capability',
  'Provider / model': 'providerModel',
  Unit: 'unit',
  Cost: 'cost',
  Price: 'price',
  Margin: 'margin',
  Active: 'active',
}
const storePrice = (cost: number, aiPct: number) => Math.round(cost * (1 + aiPct / 100) * 10000) / 10000
const fmt = (n: number) => `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`
const EMPTY_NEW = { capability: 'image', provider: '', model: '*', unit_type: 'image', cost_inr: '' }

// i18n-keys: controller.console.pricing.ai.*, controller.console.pricing.ai.units.*, controller.console.pricing.ai.capabilities.*
export default function AiPricingClient() {
  const t = useTranslations('controller.console')
  const tc = useTranslations('common')
  const capLabel = (c: string) => (t.has(`pricing.ai.capabilities.${c}`) ? t(`pricing.ai.capabilities.${c}`) : (AI_CAPABILITY_LABEL[c] ?? c))
  const unitLabel = (u: string) => (t.has(`pricing.ai.units.${u}`) ? t(`pricing.ai.units.${u}`) : u)
  const column = (c: string) => (COLUMN_KEY[c] ? t(`pricing.ai.${COLUMN_KEY[c]}`) : c)
  const canWrite = useCanWrite('ecom_billing:write')
  const [rows, setRows] = useState<Row[] | null>(null)
  const [cap, setCap] = useState<Cap>('all')
  const toast = useActionToast()
  const setMsg = (m: { ok: boolean; text: string }) => toast.result(m)
  const [adding, setAdding] = useState(false)
  const [draft, setDraft] = useState(EMPTY_NEW)
  const [aiPct, setAiPct] = useState<number | null>(null)

  useEffect(() => {
    api<{ rows: Row[] }>('/api/admin/ecom/ai-pricing').then(({ ok, data }) => {
      if (ok) setRows(data.rows)
      else setMsg({ ok: false, text: data.error || t('pricing.ai.loadFailed') })
    })
  }, [])

  const shown = useMemo(() => (rows ?? []).filter(r => cap === 'all' || r.capability === cap), [rows, cap])

  async function patch(id: string, body: Partial<Pick<Row, 'cost_inr' | 'active'>>) {
    const { ok, data } = await api<{ row: Row }>('/api/admin/ecom/ai-pricing', { method: 'PATCH', json: { id, ...body } })
    if (!ok) return setMsg({ ok: false, text: data.error || t('pricing.ai.updateFailed') })
    setRows(rs => (rs ?? []).map(r => (r.id === id ? data.row : r)))
    setMsg({ ok: true, text: t('pricing.ai.saved') })
  }

  async function add() {
    const { ok, data } = await api<{ row: Row }>('/api/admin/ecom/ai-pricing', {
      method: 'POST',
      json: { ...draft, cost_inr: Number(draft.cost_inr || 0) },
    })
    if (!ok) return setMsg({ ok: false, text: data.error || t('pricing.ai.addFailed') })
    setRows(rs => [...(rs ?? []), data.row])
    setDraft(EMPTY_NEW)
    setAdding(false)
    setMsg({ ok: true, text: t('pricing.ai.rowAdded') })
  }

  return (
    <div className="space-y-4">
      <MarginCard kind="ai" onChange={setAiPct} />
      <Tabs
        tabs={CAPS.map(c => ({ id: c, label: capLabel(c) }))}
        value={cap}
        onChange={setCap}
        actions={canWrite ? <TabAction icon={<Plus className="w-4 h-4" />} label={t('pricing.ai.addRow')} onClick={() => setAdding(a => !a)} /> : undefined}
      />

      {adding && canWrite && (
        <div className="bg-surface-elevated border border-border-default rounded-xl p-4 sm:p-5 grid gap-3 grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-6 items-end">
          <Field label={t('pricing.ai.capability')}>
            <AdminSelect
              value={draft.capability}
              onChange={v => setDraft({ ...draft, capability: v })}
              options={CAPS.filter(c => c !== 'all').map(c => ({ value: c as string, label: capLabel(c) }))}
            />
          </Field>
          <Field label={t('pricing.ai.provider')}>
            <input className={ctl} value={draft.provider} placeholder="razer" onChange={e => setDraft({ ...draft, provider: e.target.value })} />
          </Field>
          <Field label={t('pricing.ai.model')}>
            <input className={ctl} value={draft.model} onChange={e => setDraft({ ...draft, model: e.target.value })} />
          </Field>
          <Field label={t('pricing.ai.unit')}>
            <AdminSelect
              value={draft.unit_type}
              onChange={v => setDraft({ ...draft, unit_type: v })}
              options={UNITS.map(u => ({ value: u, label: unitLabel(u) }))}
            />
          </Field>
          <Field label={t('pricing.ai.costInr')}>
            <input className={ctl} type="number" min="0" step="0.0001" value={draft.cost_inr} onChange={e => setDraft({ ...draft, cost_inr: e.target.value })} />
          </Field>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={`${btnPrimary} h-control py-0`} onClick={add} disabled={!draft.provider.trim()}>
              {t('pricing.ai.add')}
            </button>
            <button type="button" className={`${btnGhost} h-control py-0`} onClick={() => setAdding(false)}>
              {tc('actions.cancel')}
            </button>
          </div>
        </div>
      )}

      {!rows ? (
        <LoadingTable columns={AI_PRICE_COLUMNS.map(column)} numeric={AI_PRICE_NUMERIC.map(column)} rows={6} />
      ) : shown.length === 0 ? (
        <Empty msg={t('pricing.ai.empty')} />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border-default bg-surface-elevated">
          <table className="w-full text-sm">
            <thead className="bg-surface-secondary text-foreground-muted">
              <tr>
                <th className="text-left px-4 py-3 font-medium">{t('pricing.ai.capability')}</th>
                <th className="text-left px-4 py-3 font-medium">{t('pricing.ai.providerModel')}</th>
                <th className="text-left px-4 py-3 font-medium">{t('pricing.ai.unit')}</th>
                <th className="text-right px-4 py-3 font-medium">{t('pricing.ai.cost')}</th>
                <th className="text-right px-4 py-3 font-medium">{t('pricing.ai.storePrice')}</th>
                <th className="text-right px-4 py-3 font-medium">{t('pricing.ai.margin')}</th>
                <th className="text-center px-4 py-3 font-medium">{t('pricing.ai.active')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-default">
              {shown.map(r => {
                const price = aiPct == null ? r.price_inr : storePrice(r.cost_inr, aiPct)
                return (
                  <tr key={r.id} className={r.active ? '' : 'opacity-60'}>
                    <td className="px-4 py-2.5 text-foreground">{capLabel(r.capability)}</td>
                    <td className="px-4 py-2.5 text-foreground">
                      {r.provider}
                      <span className="block text-xs text-foreground-muted font-mono">{r.model === '*' ? t('pricing.ai.default') : r.model}</span>
                    </td>
                    <td className="px-4 py-2.5 text-foreground-secondary">{unitLabel(r.unit_type)}</td>
                    <td className="px-4 py-2.5 text-right">
                      <MoneyCell value={r.cost_inr} editable={canWrite} onSave={v => patch(r.id, { cost_inr: v })} />
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <span className="tabular-nums text-foreground">{fmt(price)}</span>
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums">
                      {aiPct == null ? '' : <Badge tone="green">{`${aiPct}%`}</Badge>}
                    </td>
                    <td className="px-4 py-2.5 text-center">
                      <input
                        type="checkbox"
                        aria-label={t('pricing.ai.active')}
                        checked={r.active}
                        disabled={!canWrite}
                        onChange={e => patch(r.id, { active: e.target.checked })}
                      />
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="block text-xs text-foreground-muted mb-1">{label}</span>
      {children}
    </label>
  )
}

function MoneyCell({ value, editable, onSave }: { value: number; editable: boolean; onSave: (v: number) => void }) {
  const t = useTranslations('controller.console')
  const [v, setV] = useState(String(value))
  useEffect(() => setV(String(value)), [value])
  if (!editable) return <span className="tabular-nums text-foreground">{fmt(value)}</span>
  const commit = () => {
    const n = Number(v)
    if (Number.isFinite(n) && n >= 0 && n !== value) onSave(n)
    else setV(String(value))
  }
  return (
    <input
      type="number"
      min="0"
      step="0.0001"
      aria-label={t('pricing.ai.amountInr')}
      className={`${inputCls} !w-28 h-control !py-0 text-right tabular-nums ml-auto`}
      value={v}
      onChange={e => setV(e.target.value)}
      onBlur={commit}
      onKeyDown={e => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    />
  )
}
