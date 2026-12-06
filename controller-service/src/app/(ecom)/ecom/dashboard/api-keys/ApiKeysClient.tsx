'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { intlTag } from '@jeffi/i18n'
import { ExternalLink, KeyRound } from 'lucide-react'
import { useToast } from '@/contexts/ToastContext'
import { useConfirm } from '@/contexts/ConfirmContext'
import { SandTableLoading } from '../_components/Skeleton'
import { Card } from '../_components/Card'
import { EmptyState } from '../_components/EmptyState'
import { ChoiceChips, fieldCls } from '../../_ui'
import { fieldRow, primaryBtn } from '../../onboard/ui'

interface Key { id: string; name: string; key_prefix: string; scopes: string[]; status: string; last_used_at: string | null; created_at: string; requests_30d: number; spend_paise_30d: string }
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
  const locale = useLocale()
  const columns = [t('apiKeys.columns.name'), t('apiKeys.columns.key'), t('apiKeys.columns.scopes'), t('apiKeys.columns.usage'), t('apiKeys.columns.lastUsed'), '']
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
  return (
    <div className="space-y-6">
      {!noService && (!services.messaging || !services.documents) && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl org-sand px-5 py-3 text-sm">
          <span>{t('apiKeys.alsoNeed', { service: t(`shared.serviceName.${other}`) })}</span>
          <Link href="/dashboard/services" className="text-sm font-semibold ecom-accent-text hover:underline">{t('apiKeys.goToServices')}</Link>
        </div>
      )}

      {created && (
        <div className="rounded-[2rem] org-peach p-6">
          <p className="font-display font-black text-xl">{t('apiKeys.newKey.title')}</p>
          <p className="text-sm text-foreground-secondary mt-1">{t('apiKeys.newKey.copyNow')}</p>
          <code className="block mt-3 rounded-xl bg-surface-elevated px-4 py-3 text-sm break-all select-all">{created}</code>
          <pre className="mt-4 rounded-xl bg-[#2a2822] text-[#f3ead9] p-4 text-xs overflow-x-auto">{`curl ${docsUrl}/v1/messages \\
  -H "Authorization: Bearer ${created}" \\
  -H "Content-Type: application/json" \\
  -d '${services.messaging
    ? '{"channel":"sms","to":"+91<your mobile number>","template":"otp/login","variables":{"code":"4821","ttl_minutes":"10"}}'
    : '{"seller":{"name":"Your Store","state":"Karnataka"},"buyer":{"name":"Priya Sharma","state":"Tamil Nadu"},"items":[{"description":"Cordless drill","quantity":1,"unit_price":6499}]}'}'`.replace('/v1/messages', services.messaging ? '/v1/messages' : '/v1/documents/invoice')}</pre>
          <p className="mt-2 text-xs text-foreground-secondary">{t('apiKeys.newKey.replaceNumber')}</p>
          <button onClick={() => setCreated(null)} className="mt-4 text-sm org-brown font-semibold hover:underline">{t('apiKeys.newKey.done')}</button>
        </div>
      )}

      {!noService && (
        <Card title={t('apiKeys.createTitle')}>
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-4 items-end">
            <label className="block"><span className="text-xs text-foreground-muted">{t('apiKeys.name')}</span><input value={name} onChange={e => setName(e.target.value)} placeholder={t('apiKeys.namePlaceholder')} className={`mt-1 w-full rounded-xl bg-surface-elevated px-4 py-2.5 text-sm ${fieldCls}`} /></label>
            <button onClick={create} disabled={busy || name.length < 1 || scopes.length === 0} className={`${primaryBtn} ${fieldRow}`}>{t('apiKeys.createKey')}</button>
          </div>
          <ChoiceChips multiple ariaLabel={t('apiKeys.columns.scopes')} className="mt-4" value={scopes} onChange={setScopes}
            options={SCOPES.filter(([, , s]) => !s || services[s]).map(([k, l]) => ({ value: k, label: t(`apiKeys.scopeNames.${l}`) }))} />
        </Card>
      )}

      <Card title={t('apiKeys.keys')}>
        {keys === null ? <SandTableLoading columns={columns} rows={3} /> : keys.length === 0 ? (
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
          <div className="-mx-6 -mb-6 overflow-x-auto"><table className="w-full text-sm min-w-[640px]"><thead className="org-sand text-foreground-secondary"><tr>{columns.map(h => <th key={h} className="px-6 py-2 text-left text-xs font-semibold">{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-border-default">{keys.map(k => <tr key={k.id} className={k.status === 'revoked' ? 'opacity-50' : ''}><td className="px-6 py-2.5 font-medium">{k.name}</td><td className="px-6 py-2.5 font-mono text-xs">{k.key_prefix}…</td><td className="px-6 py-2.5 text-xs text-foreground-secondary">{t('apiKeys.scopeCount', { count: k.scopes.length })}</td><td className="px-6 py-2.5 text-xs">{t('apiKeys.usageLine', { requests: String(k.requests_30d), amount: (Number(k.spend_paise_30d) / 100).toFixed(2) })}</td><td className="px-6 py-2.5 text-xs text-foreground-secondary">{k.last_used_at ? new Date(k.last_used_at).toLocaleString(intlTag(locale)) : '—'}</td><td className="px-6 py-2.5 text-right">{k.status === 'active' ? <button onClick={() => revoke(k)} className="text-xs text-[#8a2e1f] hover:underline">{t('apiKeys.revoke')}</button> : <span className="text-xs">{t('apiKeys.revoked')}</span>}</td></tr>)}</tbody></table></div>
        )}
      </Card>
      <p className="text-sm text-foreground-secondary">
        {t('apiKeys.reference')}{' '}
        <a href={`${docsUrl}/docs`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 org-brown font-semibold hover:underline">
          {t('apiKeys.documentation')} <ExternalLink aria-hidden className="h-3.5 w-3.5" />
        </a>
      </p>
    </div>
  )
}
