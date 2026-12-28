'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { isIndiaStore } from '@/lib/region/country-policy'
import { samplePhone } from '@/lib/shared/phone'
import { useStoreCountry } from '@controller/components/ecom/StoreRegion'
import { Card } from '../_components/Card'
import { Segmented } from '../../_ui'
import CopyButton from './CopyButton'

const SAMPLE_BODY = {
  messages: '{"channel":"sms","to":"+91<your mobile number>","template":"otp/login","variables":{"code":"4821","ttl_minutes":"10"}}',
  documents: '{"seller":{"name":"Your Store","state":"Karnataka"},"buyer":{"name":"Priya Sharma","state":"Tamil Nadu"},"items":[{"description":"Cordless drill","quantity":1,"unit_price":6499}]}',
}

/** The sample calls' bodies; a store abroad gets a number of its own country, and no Indian state. */
export const sampleBody = (country: string): typeof SAMPLE_BODY => (isIndiaStore({ country }) ? SAMPLE_BODY : {
  messages: `{"channel":"sms","to":"${samplePhone(country).replace(/\s/g, '')}","template":"otp/login","variables":{"code":"4821","ttl_minutes":"10"}}`,
  documents: '{"seller":{"name":"Your Store"},"buyer":{"name":"Alex Morgan"},"items":[{"description":"Cordless drill","quantity":1,"unit_price":120}]}',
})

type Endpoint = '/v1/messages' | '/v1/documents/invoice' | '/v1/wallet'
type Lang = 'curl' | 'node' | 'python'
const LANGS: { value: Lang; label: string }[] = [{ value: 'curl', label: 'curl' }, { value: 'node', label: 'Node' }, { value: 'python', label: 'Python' }]

// Always reads the key from JEFFI_API_KEY: this panel never holds a real one.
function snippets(base: string, endpoint: Endpoint, sample: typeof SAMPLE_BODY): Record<Lang, string> {
  const url = `${base}${endpoint}`
  const body = endpoint === '/v1/messages' ? sample.messages : endpoint === '/v1/documents/invoice' ? sample.documents : null
  const pretty = body ? JSON.stringify(JSON.parse(body), null, 2) : ''
  const curl = [
    `curl -X ${body ? 'POST' : 'GET'} ${url}`,
    `  -H "Authorization: Bearer $JEFFI_API_KEY"`,
    ...(body ? [`  -H "Content-Type: application/json"`, `  -H "Idempotency-Key: order-1001"`, `  -d '${body}'`] : []),
  ].join(' \\\n')
  const node = body
    ? `const res = await fetch('${url}', {
  method: 'POST',
  headers: {
    Authorization: \`Bearer \${process.env.JEFFI_API_KEY}\`,
    'Content-Type': 'application/json',
    'Idempotency-Key': 'order-1001',
  },
  body: JSON.stringify(${pretty.replace(/\n/g, '\n  ')}),
})
console.log(res.status, await res.json())`
    : `const res = await fetch('${url}', {
  headers: { Authorization: \`Bearer \${process.env.JEFFI_API_KEY}\` },
})
console.log(res.status, await res.json())`
  const python = `import os, requests

res = requests.${body ? 'post' : 'get'}(
    "${url}",
    headers={
        "Authorization": f"Bearer {os.environ['JEFFI_API_KEY']}",${body ? '\n        "Idempotency-Key": "order-1001",' : ''}
    },${body ? `\n    json=${pretty.replace(/\n/g, '\n    ')},` : ''}
)
print(res.status_code, res.json())`
  return { curl, node, python }
}

/** The same call in three languages, for the endpoints this workspace's services open. */
export default function CodeSamples({ base, services }: { base: string; services: { messaging: boolean; documents: boolean } }) {
  const t = useTranslations('controller.ecom')
  const sample = sampleBody(useStoreCountry())
  const endpoints: Endpoint[] = [...(services.messaging ? ['/v1/messages' as const] : []), ...(services.documents ? ['/v1/documents/invoice' as const] : []), '/v1/wallet']
  const [endpoint, setEndpoint] = useState<Endpoint>(endpoints[0])
  const [lang, setLang] = useState<Lang>('curl')
  const code = snippets(base, endpoint, sample)
  return (
    <Card title={t('apiKeys.code.title')}>
      <p className="text-sm text-foreground-secondary [overflow-wrap:anywhere]">{t('apiKeys.code.hint')}</p>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <Segmented<Lang> ariaLabel={t('apiKeys.code.language')} size="sm" value={lang} onChange={setLang} options={LANGS} />
        <Segmented<Endpoint> ariaLabel={t('apiKeys.code.endpoint')} size="sm" wrap="rows" value={endpoint} onChange={setEndpoint}
          options={endpoints.map(e => ({ value: e, label: e }))} />
      </div>
      <div className="org-band relative mt-3 overflow-hidden rounded-2xl max-md:rounded-xl">
        {/* All three share one cell, so the panel keeps its height while they crossfade. */}
        <div className="grid grid-cols-[minmax(0,1fr)]">
          {LANGS.map(l => (
            <pre key={l.value} aria-hidden={l.value !== lang}
              className={`col-start-1 row-start-1 overflow-x-auto p-4 pe-14 text-xs leading-relaxed transition-[opacity,visibility] duration-500 motion-reduce:transition-none ${l.value === lang ? 'visible opacity-100' : 'invisible opacity-0'}`}>
              <code>{code[l.value]}</code>
            </pre>
          ))}
        </div>
        <CopyButton iconOnly value={code[lang]} label={t('apiKeys.copyCode')} copiedLabel={t('apiKeys.copied')} className="absolute end-1 top-1 text-[var(--org-band-text)]" />
      </div>
      <ul className="mt-3 list-disc space-y-1 ps-5 text-xs text-foreground-secondary">
        <li>{t('apiKeys.code.rate')}</li>
        <li>{t('apiKeys.code.idempotency')}</li>
        <li>{t('apiKeys.code.wallet')}</li>
      </ul>
    </Card>
  )
}
