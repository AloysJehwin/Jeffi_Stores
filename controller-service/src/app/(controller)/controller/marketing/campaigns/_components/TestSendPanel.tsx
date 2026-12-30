'use client'

import { useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { Send } from 'lucide-react'
import AdminSelect from '@/components/admin/AdminSelect'
import { Card, FormButton, FormField, TextInput, api } from '@/components/admin/kit'
import type { TestResult } from '@controller/lib/ecom-campaigns/engine'
import type { CampaignTemplate } from '@controller/lib/ecom-campaigns/templates'
import { stepChannels, type Step } from '@controller/lib/ecom-campaigns/types'
import { API, languageName, useLoad } from './shared'

// i18n-keys: controller.marketing.campaigns.test.result.*
export default function TestSendPanel({ id, steps, onSent }: { id: string; steps: Step[]; onSent: () => void }) {
  const t = useTranslations('controller.marketing')
  const page = useLocale()
  const [step, setStep] = useState(0)
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [locale, setLocale] = useState('en')
  const [busy, setBusy] = useState(false)
  const [results, setResults] = useState<TestResult[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const channels = steps[step] ? stepChannels(steps[step]) : []
  const needsPhone = channels.some(c => c !== 'email')
  const { data } = useLoad<{ templates: CampaignTemplate[] }>(channels.includes('whatsapp') ? `${API}/templates?channel=whatsapp` : null)
  const languages = data?.templates?.find(x => x.slug === steps[step]?.whatsapp?.slug)?.languages ?? []
  const language = languages.find(l => l === locale) ?? 'en'

  async function send() {
    setBusy(true)
    setError(null)
    const r = await api<{ results: TestResult[] }>(`${API}/${id}/test`, { method: 'POST', json: { step, email, phone, ...(languages.length ? { locale: language } : {}) } })
    setBusy(false)
    if (!r.ok) return setError(r.data.error || t('campaigns.common.failed'))
    setResults(r.data.results)
    onSent()
  }

  return (
    <Card title={t('campaigns.test.title')} hint={t('campaigns.test.hint')}>
      <div className="grid gap-3 sm:grid-cols-3">
        {steps.length > 1 && (
          <FormField label={t('campaigns.test.step')}>
            <AdminSelect value={String(step)} onChange={v => (setStep(Number(v)), setResults(null))} options={steps.map((_, i) => ({ value: String(i), label: t('campaigns.step.title', { n: i + 1 }) }))} />
          </FormField>
        )}
        {channels.includes('email') && (
          <FormField label={t('campaigns.test.email')}>
            <TextInput type="email" value={email} onChange={e => setEmail(e.target.value)} />
          </FormField>
        )}
        {needsPhone && (
          <FormField label={t('campaigns.test.phone')}>
            <TextInput type="tel" value={phone} onChange={e => setPhone(e.target.value)} />
          </FormField>
        )}
        {languages.length > 0 && (
          <FormField label={t('campaigns.test.language')}>
            <AdminSelect value={language} onChange={setLocale} options={['en', ...languages].map(l => ({ value: l, label: languageName(l, page) }))} />
          </FormField>
        )}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <FormButton type="button" icon={Send} pending={busy} disabled={!email.trim() && !phone.trim()} onClick={send}>
          {t('campaigns.test.send')}
        </FormButton>
        {error && <span className="text-sm text-red-600">{error}</span>}
      </div>
      {results && (
        <ul className="mt-3 space-y-1 text-sm">
          {results.map(r => (
            <li key={r.channel} className="flex flex-wrap gap-2">
              <span className="font-medium text-foreground">{t(`campaigns.channels.${r.channel}`)}</span>
              <span className={r.status === 'sent' ? 'text-green-600' : 'text-red-600'}>{t(`campaigns.test.result.${r.status}`)}</span>
              {r.to && <span className="font-mono text-xs text-foreground-muted">{r.to}</span>}
              {r.reason && <span className="text-foreground-muted">{r.reason}</span>}
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}
