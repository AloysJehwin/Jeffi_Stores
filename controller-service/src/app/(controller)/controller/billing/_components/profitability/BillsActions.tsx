'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Plus, RefreshCw, Trash2 } from 'lucide-react'
import AdminSelect from '@/components/admin/AdminSelect'
import DatePicker from '@/components/ui/DatePicker'
import { btnGhost, btnPrimary, inputCls } from '@/components/admin/kit/core'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import type { Period } from '@/lib/overview/period'
import type { StoreOption } from '@controller/lib/overviews/profitability'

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

const CATEGORIES = [
  ['ai', 'AI providers'],
  ['cloud', 'Cloud'],
  ['messaging', 'Messaging'],
  ['domains', 'Domains'],
  ['fees', 'Payment fees'],
  ['other', 'Other'],
  ['credits', 'Credit (lowers what is paid)'],
] as const

const DEFAULT_CATEGORY: Record<string, string> = { google: 'ai', replicate: 'ai', sarvam: 'ai', anthropic: 'ai', azure: 'cloud', aws: 'cloud', twilio: 'messaging', razorpay: 'fees' }

async function send(method: string, url: string, body?: unknown): Promise<string | null> {
  const res = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined }).catch(() => null)
  if (!res) return 'Network error'
  if (res.ok) return null
  const d = await res.json().catch(() => null)
  return d?.error || `Failed (${res.status})`
}

/** Sync now and Record a bill, at the top of the Bills card. */
export default function BillsActions({ period, stores, tenant }: { period: Period; stores: StoreOption[]; tenant: string }) {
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
    if (!res?.ok) return setMsg(d?.error || 'Sync failed')
    const results: { source: string; ok: boolean; skipped?: string; error?: string; rows: number }[] = d?.results ?? []
    const ran = results.filter(r => !r.skipped)
    setMsg(ran.length ? ran.map(r => (r.ok ? `${r.source}: ${r.rows} rows` : `${r.source}: ${r.error}`)).join(' · ') : 'No bill source is set up yet')
    start(() => router.refresh())
  }

  if (!canWrite) return null
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={sync} disabled={busy || pending} className={btnGhost}>
          <RefreshCw className={`h-4 w-4 ${busy ? 'animate-spin' : ''}`} aria-hidden /> {busy ? 'Syncing…' : 'Sync now'}
        </button>
        <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open} className={btnPrimary}>
          <Plus className="h-4 w-4" aria-hidden /> Record a bill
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
    if (!who) return setErr('Name the provider')
    if (!amount.trim() || !Number.isFinite(value)) return setErr('Enter the amount')
    setSaving(true)
    setErr(null)
    const error = await send('POST', API, { provider: who, service: service.trim(), category, from, to, amount: value, currency, tenantId: store || null, ref: ref.trim(), note: note.trim() || null })
    setSaving(false)
    if (error) return setErr(error)
    onSaved()
  }

  const label = 'block text-[11px] font-medium text-foreground-muted mb-1'
  return (
    <form onSubmit={submit} aria-label="Record a bill" className="grid grid-cols-1 gap-3 rounded-xl bg-surface-secondary p-3 sm:grid-cols-2 xl:grid-cols-4">
      <div>
        <span className={label}>Provider</span>
        <AdminSelect
          ariaLabel="Provider"
          value={provider}
          options={PROVIDERS.map(([value, l]) => ({ value, label: l }))}
          onChange={v => {
            setProvider(v)
            if (DEFAULT_CATEGORY[v]) setCategory(DEFAULT_CATEGORY[v])
          }}
        />
        {provider === 'other' && <input aria-label="Provider name" value={other} onChange={e => setOther(e.target.value)} placeholder="e.g. hetzner" className={`${inputCls} mt-2`} />}
      </div>
      <div>
        <span className={label}>For</span>
        <AdminSelect ariaLabel="Category" value={category} options={CATEGORIES.map(([value, l]) => ({ value, label: l }))} onChange={setCategory} />
      </div>
      <label className="block">
        <span className={label}>Service or line</span>
        <input value={service} onChange={e => setService(e.target.value)} placeholder="e.g. Gemini API, Veo" className={inputCls} />
      </label>
      <div>
        <span className={label}>Store (optional)</span>
        <AdminSelect ariaLabel="Store" value={store} options={[{ value: '', label: 'Whole platform' }, ...stores.map(s => ({ value: s.id, label: s.name }))]} onChange={setStore} />
      </div>
      <div>
        <span className={label}>From</span>
        <DatePicker aria-label="Bill from" value={from} max={to} onChange={v => v && setFrom(v)} />
      </div>
      <div>
        <span className={label}>To</span>
        <DatePicker aria-label="Bill to" value={to} min={from} onChange={v => v && setTo(v)} />
      </div>
      <div className="flex gap-2">
        <label className="block flex-1">
          <span className={label}>Amount</span>
          <input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} placeholder="0.00" className={inputCls} />
        </label>
        <div className="w-24">
          <span className={label}>Currency</span>
          <AdminSelect ariaLabel="Currency" value={currency} options={[{ value: 'INR', label: 'INR' }, { value: 'USD', label: 'USD' }]} onChange={setCurrency} />
        </div>
      </div>
      <label className="block">
        <span className={label}>Invoice no. (optional)</span>
        <input value={ref} onChange={e => setRef(e.target.value)} className={inputCls} />
      </label>
      <label className="block sm:col-span-2 xl:col-span-3">
        <span className={label}>Note (optional)</span>
        <input value={note} onChange={e => setNote(e.target.value)} placeholder="e.g. November invoice, Ultra plan credit" className={inputCls} />
      </label>
      <div className="flex items-end gap-2">
        <button type="submit" disabled={saving} className={btnPrimary}>
          {saving ? 'Saving…' : 'Save bill'}
        </button>
        <button type="button" onClick={onCancel} className={btnGhost}>
          Cancel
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
  const router = useRouter()
  const [pending, start] = useTransition()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const canWrite = useCanWrite('ecom_billing')
  if (!canWrite) return null
  return (
    <span className="inline-flex items-center gap-1">
      <button
        type="button"
        aria-label={`Delete ${label}`}
        disabled={busy || pending}
        onClick={async () => {
          if (!window.confirm(`Delete the bill "${label}"?`)) return
          setBusy(true)
          const error = await send('DELETE', `${API}?id=${encodeURIComponent(id)}`)
          setBusy(false)
          if (error) return setErr(error)
          start(() => router.refresh())
        }}
        className="rounded p-1 text-foreground-muted hover:text-red-600"
      >
        <Trash2 className="h-4 w-4" aria-hidden />
      </button>
      {err && <span className="text-[11px] text-red-600">{err}</span>}
    </span>
  )
}
