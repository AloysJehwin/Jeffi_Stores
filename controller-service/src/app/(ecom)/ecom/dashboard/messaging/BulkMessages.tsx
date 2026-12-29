'use client'

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import Papa from 'papaparse'
import { FileDown, FileUp, Loader2, Mail, MessageCircle, MessageSquare, Search, X } from 'lucide-react'
import { Card } from '../_components/Card'
import BulkJobs, { Pill, type BulkItem } from '../_components/BulkJobs'
import { costAndBalance, fmt } from '../_components/finance'
import { useToast } from '@/contexts/ToastContext'
import AIEnrichButton, { ECOM_ENRICH_ENDPOINT } from '@/components/admin/AIEnrichButton'
import { samplePhone } from '@/lib/shared/phone'
import { useStoreCountry } from '@controller/components/ecom/StoreRegion'
import { Segmented, fieldCls, focusRing } from '../../_ui'
import { primaryBtn } from '../../onboard/ui'
import { Sk } from '../_components/Skeleton'

type Channel = 'email' | 'sms' | 'whatsapp'
type Row = Record<string, string>
interface Tpl { slug: string; name: string; channel: Channel }

const API = '/api/ecom/svc/messaging'
const BASE = `${API}/messages/bulk`
const CHANNELS: Array<{ key: Channel; label: string; icon: typeof Mail }> = [
  { key: 'email', label: 'Email', icon: Mail }, { key: 'sms', label: 'SMS', icon: MessageSquare }, { key: 'whatsapp', label: 'WhatsApp', icon: MessageCircle },
]
const TOKEN = /\{\{?\s*([a-zA-Z0-9_]+)\s*\}?\}/g
// Filled by the API on every send.
const AUTO = new Set(['store_name', 'store_email', 'store_phone', 'store_web', 'current_year', 'date', 'customer_email'])
const RESERVED = new Set(['to', 'reference', 'media_url', 'button_url'])
const TO_ALIASES = ['to', 'email', 'phone', 'mobile']
const BAD = 'org-rose org-burgundy-text'

/** `balance`: the wallet's rupees, what the cost is checked against; `wallet`: as the Wallet page shows it, the cost read in its
 *  currency too. */
export default function BulkMessages({ prices, balance, wallet }: { prices: Record<string, number>; balance: number; wallet?: { balance: number; currency: string; perInr: number } }) {
  const t = useTranslations('controller.ecom')
  const { showToast } = useToast()
  const country = useStoreCountry()
  const [channel, setChannel] = useState<Channel>('email')
  const [templates, setTemplates] = useState<Tpl[] | null>(null)
  const [query, setQuery] = useState('')
  const [tpl, setTpl] = useState<{ slug: string; name: string; tokens: string[] } | null>(null)
  const [file, setFile] = useState<{ name: string; rows: Row[]; headers: string[] } | null>(null)
  const [reference, setReference] = useState('')
  const [busy, setBusy] = useState(false)
  const [refresh, setRefresh] = useState(0)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    // A fast channel switch never shows the previous channel's templates.
    let live = true
    setTemplates(null); setTpl(null)
    fetch(`${API}/v2/templates?channel=${channel}`).then(r => r.json()).then(d => live && setTemplates(d.items ?? [])).catch(() => live && setTemplates([]))
    return () => { live = false }
  }, [channel])

  async function pickTemplate(item: Tpl) {
    const r = await fetch(`${API}/v2/templates/${channel}/${encodeURIComponent(item.slug)}`)
    if (!r.ok) return showToast(t('messaging.bulk.openError'), 'error')
    const d = await r.json()
    const v = d.current_version ?? d
    const tokens = [...new Set([...`${v.subject ?? ''} ${v.body ?? ''}`.matchAll(TOKEN)].map(m => m[1]))].filter(k => !AUTO.has(k))
    setTpl({ slug: item.slug, name: item.name || item.slug, tokens })
  }

  function onFile(f: File | undefined) {
    if (!f) return
    Papa.parse<Row>(f, {
      header: true, skipEmptyLines: 'greedy', transformHeader: h => h.trim().replace(/\s+/g, '_'),
      complete: r => { setFile({ name: f.name, rows: r.data, headers: r.meta.fields ?? [] }); setReference(f.name.replace(/\.csv$/i, '')) },
      error: () => showToast(t('messaging.bulk.csvError'), 'error'),
    })
    if (input.current) input.current.value = ''
  }

  const parsed = useMemo(() => {
    if (!file) return null
    const toCol = file.headers.find(h => TO_ALIASES.includes(h.toLowerCase()))
    const varCols = file.headers.filter(h => h !== toCol && !RESERVED.has(h.toLowerCase()))
    const errors: string[] = []
    if (!toCol) errors.push(t('messaging.bulk.addTo'))
    const recipients = toCol ? file.rows.map((r, i) => {
      const to = r[toCol]?.trim() ?? ''
      if (!to) errors.push(t('messaging.bulk.rowEmpty', { row: i + 2 }))
      else if (channel === 'email' ? !/^\S+@\S+\.\S+$/.test(to) : !/^\+?[\d\s-]{10,16}$/.test(to)) errors.push(t(channel === 'email' ? 'messaging.bulk.rowBadEmail' : 'messaging.bulk.rowBadPhone', { row: i + 2, value: to }))
      const variables = Object.fromEntries(varCols.map(c => [c, r[c] ?? '']).filter(([, v]) => v !== ''))
      return { to, reference: r.reference || undefined, media_url: r.media_url || undefined, button_url: r.button_url || undefined, variables }
    }) : []
    const missing = (tpl?.tokens ?? []).filter(k => !varCols.includes(k))
    return { recipients, errors, varCols, missing }
  }, [file, channel, tpl, t])

  function sample() {
    const cols = ['to', ...(tpl?.tokens ?? ['first_name']), 'reference']
    const to = channel === 'email' ? 'customer@example.com' : samplePhone(country).replace(/\s/g, '')
    const csv = [cols.join(','), cols.map(c => (c === 'to' ? to : c === 'reference' ? 'cust-1' : `<${c}>`)).join(',')].join('\n')
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }))
    a.download = `bulk-${channel}-${tpl?.slug.replace(/\W+/g, '-') ?? 'sample'}.csv`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  async function start() {
    if (!tpl || !parsed?.recipients.length) return
    setBusy(true)
    const r = await fetch(BASE, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ channel, template: tpl.slug, recipients: parsed.recipients, reference: reference || undefined }) })
    const body = await r.json().catch(() => ({}))
    setBusy(false)
    if (!r.ok) return showToast(body.message ?? t('messaging.bulk.startError'), 'error')
    showToast(t('messaging.bulk.sending', { total: body.total }), 'success')
    setFile(null)
    setRefresh(n => n + 1)
  }

  const cost = (parsed?.recipients.length ?? 0) * (prices[channel] ?? 0)
  const shown = (templates ?? []).filter(item => `${item.name} ${item.slug}`.toLowerCase().includes(query.toLowerCase()))
  const channelName = channel === 'email' ? t('messaging.email') : CHANNELS.find(c => c.key === channel)?.label ?? channel
  const codeTag = (chunks: ReactNode) => <code>{chunks}</code>

  const form = (
    <Card title={t('messaging.bulk.newSend')}>
      <div className="space-y-5 max-md:space-y-4">
        <Segmented<Channel> ariaLabel={t('messaging.channelLabel')} size="sm" value={channel} onChange={k => { setChannel(k); setFile(null) }}
          options={CHANNELS.map(c => ({ value: c.key, label: c.key === 'email' ? t('messaging.email') : c.label, icon: c.icon }))} />

        <div>
          <div className="mb-2 text-sm font-semibold">{t('messaging.bulk.template')}</div>
          {tpl ? (
            <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border-default px-3 py-2">
              <span className="min-w-0 text-sm font-medium [overflow-wrap:anywhere]">{tpl.name}</span><span className="min-w-0 font-mono text-xs text-foreground-muted [overflow-wrap:anywhere]">{tpl.slug}</span>
              <button type="button" onClick={() => { setTpl(null); setFile(null) }} className="ms-auto min-h-11 max-md:min-h-control rounded-full px-3 text-xs font-semibold org-brown ecom-focus">{t('messaging.bulk.change')}</button>
            </div>
          ) : (
            <div className={`overflow-hidden rounded-lg ${fieldCls}`}>
              <div className="flex items-center gap-2 border-b border-border-default px-3"><Search className="w-4 h-4 shrink-0 text-foreground-muted" />
                <input value={query} onChange={e => setQuery(e.target.value)} placeholder={t('messaging.bulk.search')} aria-label={t('messaging.bulk.search')} className="h-9 max-md:h-control w-full min-w-0 bg-transparent text-sm outline-none focus:shadow-none" />
              </div>
              <div className="max-h-56 overflow-y-auto">
                {templates === null ? Array.from({ length: 4 }).map((_, i) => <div key={i} className="flex items-center gap-3 px-3 py-2.5"><Sk className="h-3.5 w-40" /><Sk className="ms-auto h-3 w-24" /></div>) : shown.length === 0 ? (
                  <p className="p-3 text-xs text-foreground-muted">
                    {query
                      ? t('messaging.bulk.noMatch')
                      : t.rich('messaging.bulk.noneForChannel', {
                          channel: channelName,
                          link: chunks => <a href={`/dashboard/messaging?tab=templates&channel=${channel}`} className="font-semibold ecom-accent-text hover:underline">{chunks}</a>,
                        })}
                  </p>
                ) : shown.map(item => (
                  <button key={item.slug} type="button" onClick={() => pickTemplate(item)} className={`flex min-h-11 max-md:min-h-control w-full items-center gap-3 rounded-none px-3 py-2 text-start text-sm ecom-hover ${focusRing}`}>
                    <span className="min-w-0 truncate">{item.name || item.slug}</span><span className="ms-auto min-w-0 max-w-[50%] truncate font-mono text-[11px] text-foreground-muted">{item.slug}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {tpl && (!file ? (
          <div className="space-y-3">
            <p className="text-sm text-foreground-secondary">
              {tpl.tokens.length
                ? t.rich('messaging.bulk.csvVars', { code: codeTag, vars: () => <>{tpl.tokens.map(token => <code key={token} className="mx-0.5">{token}</code>)}</> })
                : t.rich('messaging.bulk.csvNoVars', { code: codeTag })}{' '}
              {t.rich(channel === 'whatsapp' ? 'messaging.bulk.optionalWhatsapp' : 'messaging.bulk.optional', { code: codeTag })}
            </p>
            <div className="flex flex-wrap gap-2">
              <input ref={input} type="file" accept=".csv,text/csv" hidden onChange={e => onFile(e.target.files?.[0])} />
              <button type="button" onClick={() => input.current?.click()} className="ecom-sheen inline-flex min-h-11 max-md:min-h-control max-w-full items-center gap-1.5 rounded-full ecom-accent-bg px-4 text-sm font-semibold text-white ecom-focus"><FileUp className="w-4 h-4 shrink-0" /> <span className="truncate">{t('messaging.bulk.uploadCsv')}</span></button>
              <button type="button" onClick={sample} className="inline-flex min-h-11 max-md:min-h-control max-w-full items-center gap-1.5 rounded-full border border-border-default px-4 text-sm font-semibold ecom-hover ecom-focus"><FileDown className="w-4 h-4 shrink-0" /> <span className="truncate">{t('messaging.bulk.sampleCsv')}</span></button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              <span className="min-w-0 text-sm font-semibold [overflow-wrap:anywhere]">{file.name}</span>
              <span className="text-xs text-foreground-muted">{t('messaging.bulk.recipients', { count: parsed!.recipients.length })}</span>
              <button type="button" aria-label={t('messaging.bulk.removeFile')} onClick={() => setFile(null)} className="ms-auto inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-foreground-muted ecom-hover ecom-focus"><X className="w-4 h-4" /></button>
            </div>
            <div className="flex flex-wrap gap-1.5 text-xs">
              {parsed!.varCols.map(c => <span key={c} className={`max-w-full rounded-full px-2 py-0.5 [overflow-wrap:anywhere] ${tpl.tokens.includes(c) ? 'org-sage org-sage-text' : 'org-sand'}`}>{c}</span>)}
              {parsed!.missing.map(c => <span key={c} className={`max-w-full rounded-full px-2 py-0.5 [overflow-wrap:anywhere] ${BAD}`}>{t('messaging.bulk.missingColumn', { column: c })}</span>)}
            </div>
            <label className="block text-xs text-foreground-muted">{t('messaging.bulk.jobName')}
              <div className="mt-1 flex max-w-sm items-center gap-2"><input value={reference} onChange={e => setReference(e.target.value.slice(0, 120))} className={`block h-9 max-md:h-control w-full min-w-0 rounded-lg bg-surface-elevated px-3 text-sm text-foreground ${fieldCls}`} />
                <AIEnrichButton placement="inline" fieldLabel={t('messaging.bulk.nameField')} value={reference} onChange={v => setReference(v.slice(0, 120))} scope="mailer:write" endpoint={ECOM_ENRICH_ENDPOINT} format="plain" maxLength={120} write context={`A short internal name for a bulk message job (channel ${channel}, template ${tpl?.name ?? ''}).`} /></div>
            </label>
            {parsed!.errors.length > 0 && (
              <div className={`rounded-lg p-3 text-xs [overflow-wrap:anywhere] ${BAD}`}>
                <div className="mb-1 font-semibold">{t('messaging.bulk.problems', { count: parsed!.errors.length })}</div>
                <ul className="list-disc space-y-0.5 ps-4">{parsed!.errors.slice(0, 8).map(e => <li key={e}>{e}</li>)}</ul>
              </div>
            )}
            {parsed!.missing.length > 0 && <p className="text-xs text-foreground-muted">{t('messaging.bulk.addColumns')}</p>}
            <div className="flex flex-wrap items-center justify-end gap-3">
              <span className={`text-xs ${cost > balance ? 'org-burgundy-text font-semibold' : 'text-foreground-muted'}`}>
                {t(channel !== 'email' ? 'messaging.bulk.costExact' : 'messaging.bulk.cost', costAndBalance(cost, balance, wallet))}{cost > balance ? ` — ${t('messaging.bulk.topUpOrStop')}` : ''}
              </span>
              <button type="button" disabled={busy || !parsed!.recipients.length || parsed!.errors.length > 0 || parsed!.recipients.length > 10000} onClick={start}
                className={primaryBtn}>
                {busy && <Loader2 className="w-4 h-4 animate-spin" />} {t('messaging.bulk.sendTo', { count: parsed!.recipients.length })}
              </button>
            </div>
          </div>
        ))}
      </div>
    </Card>
  )

  return (
    <BulkJobs
      base={BASE}
      form={form}
      refreshKey={refresh}
      columns={[t('messaging.columns.to'), t('messaging.bulk.reference'), t('messaging.bulk.delivery'), t('messaging.columns.charged')]}
      row={(it: BulkItem) => [
        <span key="t" className="block max-w-[16rem] truncate font-mono text-xs" title={it.to}>{it.to}</span>,
        <span key="r" className="block max-w-[14rem] truncate text-xs" title={it.reference ?? undefined}>{it.reference ?? '—'}</span>,
        it.result ? <Pill key="d" s={it.result.status} /> : '—',
        it.result ? <span key="c" className="tabular-nums">{fmt(it.result.charged_inr)}</span> : '—',
      ]}
    />
  )
}
