'use client'

import { useCallback, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Badge, Section } from '@/components/admin/channels/ui'
import AdminSelect from '@/components/admin/AdminSelect'
import { RequireWrite } from '@/contexts/AdminScopesContext'
import { useActionToast } from '@/components/admin/kit/toast'
import { FormButton } from '@/components/admin/kit/form'

type State = 'own' | 'platform' | 'not_connected'
interface Snapshot {
  providers: { id: string; label: string; state: State }[]
  defaultProvider: string
  courierRule: string
  webhook: { url: string; tokenSource: 'store' | 'platform' | null }
}

const RULES = ['recommended', 'cheapest', 'fastest']

export default function DelhiveryProvidersTab() {
  const t = useTranslations('admin.commerce')
  const toast = useActionToast()
  const [snap, setSnap] = useState<Snapshot | null>(null)
  const [defaultProvider, setDefaultProvider] = useState('delhivery')
  const [rule, setRule] = useState('recommended')
  const [saving, setSaving] = useState(false)
  const [token, setToken] = useState<string | null>(null)

  const apply = useCallback((s: Snapshot) => {
    setSnap(s)
    setDefaultProvider(s.defaultProvider)
    setRule(s.courierRule)
  }, [])

  useEffect(() => {
    fetch('/api/admin/delhivery/providers')
      .then(r => r.json())
      .then(apply)
      .catch(() => toast.error(t('delhivery.providers.loadFailed')))
  }, [apply, t, toast])

  const patch = async (body: Record<string, unknown>) => {
    setSaving(true)
    try {
      const res = await fetch('/api/admin/delhivery/providers', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || t('delhivery.providers.saveFailed'))
      apply(data)
      if (data.generatedWebhookToken) setToken(data.generatedWebhookToken)
      toast.success(t('delhivery.providers.saved'))
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setSaving(false)
    }
  }

  if (!snap) return null
  const connected = snap.providers.filter(p => p.state !== 'not_connected')
  const stateLabel = (s: State) => t(`delhivery.providers.state.${s}`)

  return (
    <div className="space-y-5">
      <Section title={t('delhivery.providers.connections')}>
        <ul className="divide-y divide-border-secondary">
          {snap.providers.map(p => (
            <li key={p.id} className="flex items-center justify-between gap-3 py-2 text-sm">
              <span className="font-medium text-foreground">{p.label}</span>
              <Badge tone={p.state === 'not_connected' ? 'muted' : 'green'}>{stateLabel(p.state)}</Badge>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-foreground-muted">{t('delhivery.providers.connectNote')}</p>
      </Section>

      <Section title={t('delhivery.providers.defaults')}>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block space-y-1 text-xs font-medium text-foreground-secondary">
            <span>{t('delhivery.providers.defaultProvider')}</span>
            <AdminSelect
              sm
              value={defaultProvider}
              options={connected.map(p => ({ value: p.id, label: p.label }))}
              onChange={setDefaultProvider}
            />
          </label>
          <label className="block space-y-1 text-xs font-medium text-foreground-secondary">
            <span>{t('delhivery.providers.courierRule')}</span>
            <AdminSelect
              sm
              value={RULES.includes(rule) ? rule : 'recommended'}
              options={RULES.map(r => ({ value: r, label: t(`delhivery.providers.rule.${r}`) }))}
              onChange={setRule}
            />
          </label>
        </div>
        <RequireWrite scope="delhivery:write">
          <FormButton type="button" disabled={saving} onClick={() => patch({ defaultProvider, courierRule: rule })}>
            {t('delhivery.providers.save')}
          </FormButton>
        </RequireWrite>
      </Section>

      <Section title={t('delhivery.providers.webhook')}>
        <p className="text-xs text-foreground-secondary">{t('delhivery.providers.webhookNote')}</p>
        <p className="mt-2 break-all font-mono text-xs text-foreground">{snap.webhook.url}</p>
        <p className="mt-1 text-xs text-foreground-muted">
          {snap.webhook.tokenSource ? t(`delhivery.providers.token.${snap.webhook.tokenSource}`) : t('delhivery.providers.token.none')}
        </p>
        {token && <p className="mt-1 break-all font-mono text-xs text-foreground">{token}</p>}
        <RequireWrite scope="delhivery:write">
          <FormButton type="button" variant="secondary" disabled={saving} onClick={() => patch({ generateWebhookToken: true })}>
            {t('delhivery.providers.generateToken')}
          </FormButton>
        </RequireWrite>
      </Section>
    </div>
  )
}
