'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Plus, RefreshCw, Trash2 } from 'lucide-react'
import AdminSelect from '@/components/admin/AdminSelect'
import DatePicker from '@/components/ui/DatePicker'
import IconButton from '@/components/ui/IconButton'
import { btnGhost, btnPrimary, inputCls } from '@/components/admin/kit/core'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useConfirm } from '@/contexts/ConfirmContext'
import type { Period } from '@/lib/overview/period'
import type { StoreOption } from '@controller/lib/overviews/profitability'
import type { Translate } from '@controller/components/controller/infrastructure/format'
import { spendGroupText } from './groups'

const API = '/api/admin/ecom/billing/costs'

const PROVIDERS = [
  ['google', 'Google (Gemini, Veo)'],
  ['replicate', 'Replicate'],
  ['sarvam', 'Sarvam'],
  ['anthropic', 'Anthropic'],
  ['azure', 'Azure'],
  ['aws', 'AWS'],
  ['twilio', 'Twilio'],
  ['razorpay', 'Razorpay'],
  ['other', 'Other…'],
] as const

const CATEGORIES = ['ai', 'cloud', 'messaging', 'domains', 'fees', 'other', 'credits'] as const

const DEFAULT_CATEGORY: Record<string, string> = { google: 'ai', replicate: 'ai', sarvam: 'ai', anthropic: 'ai', azure: 'cloud', aws: 'cloud', twilio: 'messaging', razorpay: 'fees' }

async function send(t: Translate, method: string, url: string, body?: unknown): Promise<string | null> {
  const res = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined }).catch(() => null)
  if (!res) return t('profitability.billForm.networkError')
  if (res.ok) return null
  const d = await res.json().catch(() => null)
  return d?.error || t('profitability.billForm.failedStatus', { status: String(res.status) })
}

/** Sync now and Record a bill, at the top of the Bills card. */
export default function BillsActions({ period, stores, tenant }: { period: Period; stores: StoreOption[]; tenant: string }) {
  const t = useTranslations('controller.console')
  const router = useRouter()
  const [pending, start] = useTransition()
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const canWrite = useCanWrite('ecom_billing')

  const sync = async () => {
    setBusy(true)
    setMsg(null)
    const res = await fetch(`${API}/sync`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).catch(() => null)
    const d = res ? await res.json().catch(() => null) : null
    setBusy(false)
    if (!res?.ok) return setMsg(d?.error || t('profitability.billForm.syncFailed'))
    const results: { source: string; ok: boolean; skipped?: string; error?: string; rows: number }[] = d?.results ?? []
    const ran = results.filter(r => !r.skipped)
    setMsg(ran.length ? ran.map(r => (r.ok ? t('profitability.billForm.sourceRows', { source: r.source, rows: String(r.rows) }) : `${r.source}: ${r.error}`)).join(' · ') : t('profitability.billForm.noSource'))
    start(() => router.refresh())
  }

  if (!canWrite) return null
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={sync} disabled={busy || pending} className={btnGhost}>
          <RefreshCw className={`h-4 w-4 ${busy ? 'animate-spin' : ''}`} aria-hidden /> {busy ? t('profitability.billForm.syncing') : t('profitability.billForm.syncNow')}
        </button>
        <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open} className={btnPrimary}>
          <Plus className="h-4 w-4" aria-hidden /> {t('profitability.billForm.record')}
        </button>
        {msg && (
          <p role="status" className="text-xs text-foreground-muted">
            {msg}
          </p>
        )}
      </div>
      {open && (
        <BillForm
          period={period}
          stores={stores}
          tenant={tenant}
          onCancel={() => setOpen(false)}
          onSaved={() => {
            setOpen(false)
            start(() => router.refresh())
          }}
        />
      )}
    </div>
  )
}

/** A bill entered by hand: who billed it, for what, which days, how much, and optionally which store. */
export function BillForm({ period, stores, tenant, onCancel, onSaved }: { period: Period; stores: StoreOption[]; tenant: string; onCancel: () => void; onSaved: () => void }) {
  const t = useTranslations('controller.console')
  const tc = useTranslations('common')
  const [provider, setProvider] = useState('google')
  const [other, setOther] = useState('')
  const [service, setService] = useState('')
  const [category, setCategory] = useState('ai')
  const [from, setFrom] = useState(period.from)
  const [to, setTo] = useState(period.to)
  const [amount, setAmount] = useState('')
  const [currency, setCurrency] = useState('INR')
  const [store, setStore] = useState(tenant)
  const [ref, setRef] = useState('')
  const [note, setNote] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const value = Number(amount)
    const who = provider === 'other' ? other.trim().toLowerCase() : provider
    if (!who) return setErr(t('profitability.billForm.nameProvider'))
    if (!amount.trim() || !Number.isFinite(value)) return setErr(t('profitability.billForm.enterAmount'))
    setSaving(true)
    setErr(null)
    const error = await send(t, 'POST', API, { provider: who, service: service.trim(), category, from, to, amount: value, currency, tenantId: store || null, ref: ref.trim(), note: note.trim() || null })
    setSaving(false)
    if (error) return setErr(error)
    onSaved()
  }

  const label = 'block text-[11px] font-medium text-foreground-muted mb-1'
  return (
    <form onSubmit={submit} aria-label={t('profitability.billForm.record')} className="grid grid-cols-1 gap-3 rounded-xl bg-surface-secondary p-3 sm:grid-cols-2 xl:grid-cols-4">
      <div>
        <span className={label}>{t('profitability.bills.provider')}</span>
        <AdminSelect
          ariaLabel={t('profitability.bills.provider')}
          value={provider}
          options={PROVIDERS.map(([value, l]) => ({ value, label: value === 'other' ? t('profitability.billForm.otherProvider') : l }))}
          onChange={v => {
            setProvider(v)
            if (DEFAULT_CATEGORY[v]) setCategory(DEFAULT_CATEGORY[v])
          }}
        />
        {provider === 'other' && (
          <input aria-label={t('profitability.billForm.providerName')} value={other} onChange={e => setOther(e.target.value)} placeholder={t('profitability.billForm.providerPlaceholder')} className={`${inputCls} mt-2`} />
        )}
      </div>
      <div>
        <span className={label}>{t('profitability.bills.for')}</span>
        <AdminSelect
          ariaLabel={t('profitability.billForm.category')}
          value={category}
          options={CATEGORIES.map(value => ({ value, label: value === 'credits' ? t('profitability.billForm.creditCategory') : spendGroupText(t, value) }))}
          onChange={setCategory}
        />
      </div>
      <label className="block">
        <span className={`block ${label}`}>{t('profitability.billForm.service')}</span>
        <input value={service} onChange={e => setService(e.target.value)} placeholder={t('profitability.billForm.servicePlaceholder')} className={inputCls} />
      </label>
      <div>
        <span className={label}>{t('profitability.billForm.storeOptional')}</span>
        <AdminSelect ariaLabel={t('profitability.bills.store')} value={store} options={[{ value: '', label: t('profitability.bills.wholePlatform') }, ...stores.map(s => ({ value: s.id, label: s.name }))]} onChange={setStore} />
      </div>
      <div>
        <span className={label}>{t('profitability.billForm.from')}</span>
        <DatePicker aria-label={t('profitability.billForm.billFrom')} value={from} max={to} onChange={v => v && setFrom(v)} />
      </div>
      <div>
        <span className={label}>{t('profitability.billForm.to')}</span>
        <DatePicker aria-label={t('profitability.billForm.billTo')} value={to} min={from} onChange={v => v && setTo(v)} />
      </div>
      <div className="flex gap-2">
        <label className="block flex-1">
          <span className={label}>{t('profitability.bills.amount')}</span>
          <input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} placeholder="0.00" className={inputCls} />
        </label>
        <div className="w-24">
          <span className={label}>{t('profitability.billForm.currency')}</span>
          <AdminSelect ariaLabel={t('profitability.billForm.currency')} value={currency} options={[{ value: 'INR', label: 'INR' }, { value: 'USD', label: 'USD' }]} onChange={setCurrency} />
        </div>
      </div>
      <label className="block">
        <span className={`block ${label}`}>{t('profitability.billForm.invoiceNo')}</span>
        <input value={ref} onChange={e => setRef(e.target.value)} className={inputCls} />
      </label>
      <label className="block sm:col-span-2 xl:col-span-3">
        <span className={`block ${label}`}>{t('profitability.billForm.note')}</span>
        <input value={note} onChange={e => setNote(e.target.value)} placeholder={t('profitability.billForm.notePlaceholder')} className={inputCls} />
      </label>
      <div className="flex flex-wrap items-end gap-2">
        <button type="submit" disabled={saving} className={btnPrimary}>
          {saving ? t('profitability.billForm.saving') : t('profitability.billForm.save')}
        </button>
        <button type="button" onClick={onCancel} className={btnGhost}>
          {tc('actions.cancel')}
        </button>
      </div>
      {err && (
        <p role="alert" className="text-xs text-red-600 dark:text-red-400 sm:col-span-2 xl:col-span-4">
          {err}
        </p>
      )}
    </form>
  )
}

/** Deletes a hand-entered bill. */
export function DeleteBillButton({ id, label }: { id: string; label: string }) {
  const t = useTranslations('controller.console')
  const confirm = useConfirm()
  const router = useRouter()
  const [pending, start] = useTransition()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const canWrite = useCanWrite('ecom_billing')
  if (!canWrite) return null
  return (
    <span className="inline-flex items-center gap-1">
      <IconButton
        icon={Trash2}
        label={t('profitability.billForm.deleteLabel', { label })}
        variant="danger"
        size="sm"
        disabled={busy || pending}
        onClick={async () => {
          const title = t('profitability.billForm.deleteLabel', { label })
          if (!(await confirm({ title, message: t('profitability.billForm.deleteConfirm', { label }), variant: 'danger' }))) return
          setBusy(true)
          const error = await send(t, 'DELETE', `${API}?id=${encodeURIComponent(id)}`)
          setBusy(false)
          if (error) return setErr(error)
          start(() => router.refresh())
        }}
      />
      {err && <span className="text-[11px] text-red-600">{err}</span>}
    </span>
  )
}
