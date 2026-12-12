'use client'

import { useCallback, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { useToast } from '@/contexts/ToastContext'
import { Sk } from '@/components/admin/kit/skeleton'
import { fieldInput, fieldLabel, secondaryBtn, primaryBtn } from '../onboard/ui'
import { Card } from './_components/Card'

type State = 'own' | 'platform' | 'not_connected'
interface Settings {
  defaultProvider: string
  courierRule: string
  webhookTokenSet: boolean
  providers: { id: string; state: State }[]
}

const RULES = ['recommended', 'cheapest', 'fastest']
const LABEL: Record<string, string> = { delhivery: 'Delhivery', shiprocket: 'Shiprocket' }

export default function ShippingSettings({ tenantId, webhookUrl }: { tenantId: string; webhookUrl: string }) {
  const t = useTranslations('controller.ecom')
  const { showToast } = useToast()
  const [data, setData] = useState<Settings | null>(null)
  const [provider, setProvider] = useState('delhivery')
  const [rule, setRule] = useState('recommended')
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [token, setToken] = useState<string | null>(null)

  const apply = useCallback((s: Settings) => {
    setData(s)
    setProvider(s.defaultProvider)
    setRule(s.courierRule)
  }, [])

  useEffect(() => {
    fetch(`/api/ecom/shipping-settings?tenantId=${encodeURIComponent(tenantId)}`)
      .then(async r => {
        const d = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(d.error || t('delivery.settings.loadError'))
        apply(d)
      })
      .catch((e: Error) => {
        setFailed(true)
        showToast(e.message, 'error')
      })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenantId])

  const save = async (body: Record<string, unknown>) => {
    setBusy(true)
    try {
      const res = await fetch('/api/ecom/shipping-settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tenantId, ...body }),
      })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(d.error || t('delivery.settings.saveError'))
      apply(d)
      if (d.generatedWebhookToken) setToken(d.generatedWebhookToken)
      showToast(t('delivery.settings.saved'), 'success')
    } catch (e: any) {
      showToast(e.message, 'error')
    } finally {
      setBusy(false)
    }
  }

  if (!data && failed) return null
  if (!data)
    return (
      <Card title={t('delivery.settings.title')}>
        <div role="status" aria-busy="true" aria-label={t('delivery.settings.title')}>
          <Sk className="h-3.5 w-2/3" />
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <Sk className="h-control rounded-lg" />
            <Sk className="h-control rounded-lg" />
          </div>
          <Sk className="mt-4 h-control w-24 rounded-lg" />
        </div>
      </Card>
    )
  const connected = data.providers.filter(p => p.state !== 'not_connected')
  const ownShiprocket = data.providers.find(p => p.id === 'shiprocket')?.state === 'own'
  const shiprocketOn = data.providers.find(p => p.id === 'shiprocket')?.state !== 'not_connected'

  return (
    <Card title={t('delivery.settings.title')}>
      <p className="text-sm text-foreground-secondary">{t('delivery.settings.description')}</p>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="default-carrier" className={fieldLabel}>{t('delivery.settings.defaultCarrier')}</label>
          <select id="default-carrier" value={provider} onChange={e => setProvider(e.target.value)} disabled={busy || connected.length < 2} className={fieldInput}>
            {connected.map(p => (
              <option key={p.id} value={p.id}>{LABEL[p.id] ?? p.id}</option>
            ))}
          </select>
        </div>
        {shiprocketOn && (
          <div>
            <label htmlFor="courier-rule" className={fieldLabel}>{t('delivery.settings.courierRule')}</label>
            <select id="courier-rule" value={RULES.includes(rule) ? rule : 'recommended'} onChange={e => setRule(e.target.value)} disabled={busy} className={fieldInput}>
              {RULES.map(r => (
                <option key={r} value={r}>{t(`delivery.settings.rule.${r}`)}</option>
              ))}
            </select>
          </div>
        )}
      </div>
      <button type="button" onClick={() => save({ defaultProvider: provider, courierRule: rule })} disabled={busy} className={`${primaryBtn} mt-4`}>
        {t('delivery.settings.save')}
      </button>

      {ownShiprocket && (
        <div className="mt-6 border-t border-border-default/60 pt-4">
          <h3 className="text-sm font-semibold text-foreground">{t('delivery.settings.webhook')}</h3>
          <p className="mt-1 text-sm text-foreground-secondary">{t('delivery.settings.webhookNote')}</p>
          <p className="mt-2 break-all font-mono text-xs text-foreground">{webhookUrl}</p>
          <p className="mt-1 text-xs text-foreground-muted">{data.webhookTokenSet ? t('delivery.settings.tokenSet') : t('delivery.settings.tokenNone')}</p>
          {token && (
            <div className="mt-2">
              <p className="text-xs text-foreground-secondary">{t('delivery.settings.tokenOnce')}</p>
              <p className="mt-1 break-all font-mono text-xs text-foreground">{token}</p>
            </div>
          )}
          <button type="button" onClick={() => save({ generateWebhookToken: true })} disabled={busy} className={`${secondaryBtn} mt-3`}>
            {data.webhookTokenSet ? t('delivery.settings.regenerate') : t('delivery.settings.generate')}
          </button>
        </div>
      )}
    </Card>
  )
}
