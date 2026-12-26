'use client'

import { useCallback, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { RefreshCw } from 'lucide-react'
import { Badge, Banner, Section, Table, api, type Col, type Tone } from '@/components/admin/channels/ui'
import IconButton from '@/components/ui/IconButton'
import { consoleApiBase } from '@/lib/marketplace/channels'

interface Row {
  productId: string
  name: string
  sku: string
  state: string
  sentence: string
}

const TONE: Record<string, Tone> = { active: 'green', inactive: 'amber', unmatched: 'red' }

// i18n-keys: admin.marketing.marketplace.listingState.state.*
/** Each mapped product as the marketplace sees it: listed and active, matched but off, or not matched, with what to do. */
export default function ListingStatePanel({ channel }: { channel: string }) {
  const t = useTranslations('admin.marketing')
  const [rows, setRows] = useState<Row[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    setBusy(true)
    const r = await api<{ listings: Row[] }>(`${consoleApiBase(channel)}/listings/state`)
    setBusy(false)
    if (!r.ok) return setError(r.data.error || t('marketplace.common.requestFailed'))
    setError(null)
    setRows(r.data.listings)
  }, [channel, t])

  useEffect(() => {
    void load()
  }, [load])

  const stateLabel = (s: string) => (t.has(`marketplace.listingState.state.${s}`) ? t(`marketplace.listingState.state.${s}`) : s)
  const cols: Col<Row>[] = [
    { key: 'name', label: t('marketplace.listingState.product'), render: r => r.name, sort: r => r.name },
    { key: 'sku', label: t('marketplace.listingState.sku'), render: r => <code className="text-xs">{r.sku}</code>, hideUnder: 'md' },
    { key: 'state', label: t('marketplace.listingState.stateLabel'), render: r => <Badge tone={TONE[r.state] ?? 'muted'}>{stateLabel(r.state)}</Badge>, sort: r => r.state },
    { key: 'todo', label: t('marketplace.listingState.todo'), render: r => <span className="text-xs text-foreground-secondary">{r.sentence}</span> },
  ]

  return (
    <Section title={t('marketplace.listingState.title')}>
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs text-foreground-muted">{t('marketplace.listingState.intro')}</p>
          <IconButton icon={RefreshCw} label={t('marketplace.listingState.refresh')} onClick={() => void load()} disabled={busy} />
        </div>
        {error && <Banner ok={false}>{error}</Banner>}
        {rows && <Table rows={rows} cols={cols} rowKey={r => `${r.productId}:${r.sku}`} empty={t('marketplace.listingState.empty')} />}
      </div>
    </Section>
  )
}
