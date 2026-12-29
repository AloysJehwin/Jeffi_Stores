'use client'

import { useEffect, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { motion, useReducedMotion } from 'motion/react'
import { ExternalLink, KeyRound } from 'lucide-react'
import { useToast } from '@/contexts/ToastContext'
import { useConfirm } from '@/contexts/ConfirmContext'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { useStoreCountry } from '@controller/components/ecom/StoreRegion'
import { Sk } from '../_components/Skeleton'
import { Card, StatTile } from '../_components/Card'
import { EmptyState } from '../_components/EmptyState'
import { ChoiceChips, fieldCls } from '../../_ui'
import { fieldRow, primaryBtn } from '../../onboard/ui'
import { CountUp, Zari } from '../../_ui/motion'
import KeyCard, { Sweep, type Key } from './KeyCard'
import CodeSamples, { sampleBody } from './CodeSamples'
import CopyButton from './CopyButton'

// Scope, its label key, the service it needs.
// i18n-keys: controller.ecom.apiKeys.scopeNames.*
// i18n-keys: controller.ecom.shared.serviceName.*
const SCOPES: [string, string, 'messaging' | 'documents' | null][] = [
  ['messages:send', 'messagesSend', 'messaging'], ['templates:read', 'templatesRead', 'messaging'], ['templates:write', 'templatesWrite', 'messaging'],
  ['documents:render', 'documentsRender', 'documents'], ['documents:read', 'documentsRead', 'documents'], ['wallet:read', 'walletRead', null],
]

// A service still under review is announced by the dashboard layout's banner, on every page. Services are requested on
// the Services page only, where the business verification is checked first.
export default function ApiKeysClient({ services, approved, docsUrl }: { services: { messaging: boolean; documents: boolean }; approved: boolean; docsUrl: string }) {
  const t = useTranslations('controller.ecom')
  const sample = sampleBody(useStoreCountry())
  const reduce = useReducedMotion()
  const { showToast } = useToast()
  const confirm = useConfirm()
  const [keys, setKeys] = useState<Key[] | null>(null)
  const [name, setName] = useState('')
  const [scopes, setScopes] = useState<string[]>(SCOPES.filter(([, , s]) => !s || services[s]).map(([k]) => k))
  const [created, setCreated] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const load = () => fetch('/api/ecom/api-keys').then(r => r.json()).then(d => setKeys(d.keys ?? [])).catch(() => setKeys([]))
  useEffect(() => { load() }, [])

  async function create() {
    setBusy(true)
    const r = await fetch('/api/ecom/api-keys', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, scopes }) })
    const d = await r.json().catch(() => ({}))
    setBusy(false)
    if (r.ok) { setCreated(d.key); setName(''); load() } else showToast(d.error || t('apiKeys.createError'), 'error')
  }
  async function revoke(k: Key) {
    if (!(await confirm({ title: t('apiKeys.revokeTitle'), message: t('apiKeys.revokeMessage', { name: k.name, prefix: k.key_prefix }), confirmLabel: t('apiKeys.revoke'), variant: 'danger' }))) return
    await fetch(`/api/ecom/api-keys/${k.id}`, { method: 'DELETE' }); load()
  }
  const other: 'messaging' | 'documents' = services.messaging ? 'documents' : 'messaging'
  const noService = !services.messaging && !services.documents
  const totalRequests = (keys ?? []).reduce((n, k) => n + Number(k.requests_30d || 0), 0)
  const totalSpend = (keys ?? []).reduce((n, k) => n + Number(k.spend_paise_30d || 0), 0) / 100
  const stats = [
    { key: 'active_keys', label: t('apiKeys.stats.active'), value: (keys ?? []).filter(k => k.status === 'active').length, money: false },
    { key: 'requests', label: t('apiKeys.stats.requests'), value: totalRequests, money: false },
    { key: 'spend', label: t('apiKeys.stats.spend'), value: totalSpend, money: true },
  ]
  // The sample call for the key just made, against the service it can use.
  const newCurl = created && `curl ${docsUrl}${services.messaging ? '/v1/messages' : '/v1/documents/invoice'} \\
  -H "Authorization: Bearer ${created}" \\
  -H "Content-Type: application/json" \\
  -d '${services.messaging ? sample.messages : sample.documents}'`
  return (
    <div className="space-y-6 max-md:space-y-4">
      {!noService && (!services.messaging || !services.documents) && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl max-md:rounded-xl org-sand px-5 py-3 text-sm">
          <span>{t('apiKeys.alsoNeed', { service: t(`shared.serviceName.${other}`) })}</span>
          <Link href="/dashboard/services" className="inline-flex min-h-11 items-center rounded-full text-sm font-semibold ecom-accent-text hover:underline ecom-focus">{t('apiKeys.goToServices')}</Link>
        </div>
      )}

      {created && newCurl && (
        <motion.div initial={reduce ? false : { opacity: 0, y: 20, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.5, ease: [0.2, 0.7, 0.2, 1] }} className="overflow-hidden rounded-2xl max-md:rounded-xl org-peach">
          <Zari />
          <div className="p-5 max-md:p-4 sm:p-6">
            <p className="font-display font-black text-xl">{t('apiKeys.newKey.title')}</p>
            <p className="text-sm text-foreground-secondary mt-1">{t('apiKeys.newKey.copyNow')}</p>
            <div className="relative isolate mt-3 flex flex-wrap items-center gap-2 overflow-hidden rounded-xl bg-surface-elevated py-1 ps-4 pe-1">
              <Sweep />
              <code className="min-w-0 flex-1 basis-60 py-2 text-sm break-all select-all">{created}</code>
              <CopyButton value={created} label={t('apiKeys.copyKey')} copiedLabel={t('apiKeys.copied')} className="ecom-accent-bg" />
            </div>
            <div className="org-band relative mt-4 overflow-hidden rounded-xl">
              <pre dir="ltr" className="overflow-x-auto p-4 pe-14 rtl:ps-14 text-xs">{newCurl}</pre>
              <CopyButton iconOnly value={newCurl} label={t('documents.designs.copyCurl')} copiedLabel={t('apiKeys.copied')} className="absolute end-1 top-1 text-[var(--org-band-text)]" />
            </div>
            <p className="mt-2 text-xs text-foreground-secondary">{t('apiKeys.newKey.replaceNumber')}</p>
            <button type="button" onClick={() => setCreated(null)} className="mt-2 min-h-11 rounded-full text-sm org-brown font-semibold hover:underline ecom-focus">{t('apiKeys.newKey.done')}</button>
          </div>
        </motion.div>
      )}

      {!noService && (
        <Card title={t('apiKeys.createTitle')}>
          <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_auto] gap-4 items-end">
            <label className="block"><span className="block text-xs text-foreground-muted">{t('apiKeys.name')}</span><input value={name} onChange={e => setName(e.target.value)} placeholder={t('apiKeys.namePlaceholder')} className={`mt-1 w-full rounded-xl bg-surface-elevated px-4 py-2.5 max-md:h-control text-sm ${fieldCls}`} /></label>
            <button onClick={create} disabled={busy || name.length < 1 || scopes.length === 0} className={`${primaryBtn} ${fieldRow}`}>{t('apiKeys.createKey')}</button>
          </div>
          <ChoiceChips multiple ariaLabel={t('apiKeys.columns.scopes')} className="mt-4" value={scopes} onChange={setScopes}
            options={SCOPES.filter(([, , s]) => !s || services[s]).map(([k, l]) => ({ value: k, label: t(`apiKeys.scopeNames.${l}`) }))} />
        </Card>
      )}

      {keys?.length !== 0 && (
        <WidgetArea area="portal.api_keys.kpis" className="grid grid-cols-1 gap-3 max-md:gap-4 sm:grid-cols-3">
          {stats.map(st => (
            <LiftStat key={st.key} label={st.label} value={<CountUp value={st.value} format={st.money ? 'inr' : 'number'} decimals={st.money ? 2 : 0} />} />
          ))}
        </WidgetArea>
      )}

      <Card title={t('apiKeys.keys')}>
        {keys === null ? (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {[0, 1].map(i => <Sk key={i} className="h-56 w-full rounded-2xl max-md:rounded-xl" />)}
          </div>
        ) : keys.length === 0 ? (
          <EmptyState
            bare
            icon={KeyRound}
            title={t('apiKeys.empty.title')}
            action={approved ? undefined : { href: '/dashboard/services', label: noService ? t('apiKeys.empty.addService') : t('apiKeys.goToServices') }}
          >
            {noService
              ? t('apiKeys.empty.noService')
              : approved
                ? t('apiKeys.empty.approved')
                : t('apiKeys.empty.pending', { reviewTime: t('shared.reviewTime') })}
          </EmptyState>
        ) : (
          <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {keys.map((k, i) => <KeyCard key={k.id} k={k} index={i} totalRequests={totalRequests} onRevoke={() => revoke(k)} />)}
          </ul>
        )}
      </Card>

      {!noService && <CodeSamples base={docsUrl} services={services} />}

      <p className="text-sm text-foreground-secondary">
        {t('apiKeys.reference')}{' '}
        <a href={`${docsUrl}/docs`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 max-md:relative max-md:hit-44 org-brown font-semibold hover:underline">
          {t('apiKeys.documentation')} <ExternalLink aria-hidden className="h-3.5 w-3.5" />
        </a>
      </p>
    </div>
  )
}

/** A StatTile that rises under the pointer; `label` names it in its area. */
function LiftStat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="ecom-lift min-w-0 rounded-2xl max-md:rounded-xl [&>div]:h-full">
      <StatTile label={label} value={value} sub={sub} />
    </div>
  )
}
