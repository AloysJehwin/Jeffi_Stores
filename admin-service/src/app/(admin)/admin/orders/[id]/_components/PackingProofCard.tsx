'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Card } from '@/components/admin/kit'
import { badgeCls } from '@/components/admin/kit/tones'
import type { OrderPackingSummary } from '@/lib/packing/summary'
import { useLiveRefresh } from '@/lib/client/live-refresh'

// i18n-keys: admin.packing.status.*
// i18n-keys: admin.packing.events.*

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString([], { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '')
const kg = (g: number | null) => (g ? `${g >= 1000 ? (g / 1000).toFixed(g % 1000 === 0 ? 0 : 2) : g} ${g >= 1000 ? 'kg' : 'g'}` : '-')

/** What the packing station recorded for this order. Renders nothing when it was never on the bench. */
export default function PackingProofCard({ orderId }: { orderId: string }) {
  const t = useTranslations('admin.packing')
  const [data, setData] = useState<OrderPackingSummary | null>(null)
  const [liveTick, setLiveTick] = useState(0)
  useLiveRefresh(() => setLiveTick(n => n + 1))

  useEffect(() => {
    let live = true
    fetch(`/api/admin/packing/orders/${orderId}`)
      .then(r => (r.ok ? r.json() : null))
      .then(d => live && (d || !liveTick) && setData(d))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [orderId, liveTick])

  if (!data || data.sessions.length === 0) return null
  return (
    <>
      {data.sessions.map(s => (
        <Card key={s.id} title={t('proof.title')} hint={[s.warehouseName, s.packerName ? t('proof.packedBy', { name: s.packerName }) : null, when(s.packedAt)].filter(Boolean).join(' · ')}>
          <div className="space-y-3 text-sm">
            <span className={badgeCls(s.status === 'on_hold' ? 'amber' : s.status === 'packing' ? 'blue' : 'green')}>{t(`status.${s.status}`)}</span>
            {s.packages.length > 0 && (
              <ul className="space-y-1">
                {s.packages.map(p => (
                  <li key={p.id} className="flex flex-wrap justify-between gap-2 text-foreground-secondary">
                    <span>{t('packages.box', { n: p.packageNo })}{p.lengthCm ? ` · ${p.lengthCm} x ${p.breadthCm} x ${p.heightCm} cm` : ''}</span>
                    <span className="font-mono text-foreground">{kg(p.weightGrams)}{p.awbNumber ? ` · ${p.awbNumber}` : ''}</span>
                  </li>
                ))}
              </ul>
            )}
            {s.photos.length > 0 && (
              <ul className="flex flex-wrap gap-2">
                {s.photos.map(p => (
                  <li key={p.id}>
                    <a href={p.url} target="_blank" rel="noopener noreferrer">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={p.url} alt={t('photos.alt', { kind: p.kind })} className="h-16 w-16 rounded-lg border border-border-default object-cover" />
                    </a>
                  </li>
                ))}
              </ul>
            )}
            {s.events.length > 0 && (
              <ol className="space-y-0.5 border-t border-border-default pt-2 text-xs text-foreground-muted">
                {s.events.slice(0, 8).map(e => (
                  <li key={e.id}>
                    {when(e.createdAt)} · {t(`events.${e.kind}`)}
                    {e.code ? ` · ${e.code}` : ''}
                  </li>
                ))}
              </ol>
            )}
          </div>
        </Card>
      ))}
    </>
  )
}
