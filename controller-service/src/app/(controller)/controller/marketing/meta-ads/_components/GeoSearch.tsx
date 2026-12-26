'use client'

import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { X } from 'lucide-react'
import Popover from '@/components/ui/Popover'
import { TextInput } from '@/components/admin/kit/form'
import { api } from '@/components/admin/kit/core'
import type { GeoTarget } from '@/lib/meta-ads/campaign-spec'
import { API } from './ConnectionPanel'

export const geoKey = (g: GeoTarget) => `${g.type}:${g.key}`

/** Inline location search with an attached dropdown; picked places show as removable chips. */
export default function GeoSearch({ value, onChange }: { value: GeoTarget[]; onChange: (v: GeoTarget[]) => void }) {
  const t = useTranslations('controller.marketing')
  const [q, setQ] = useState('')
  const [rows, setRows] = useState<GeoTarget[]>([])
  const [loading, setLoading] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const term = q.trim()
    if (term.length < 2) {
      setRows([])
      setLoading(false)
      return
    }
    let live = true
    setLoading(true)
    const timer = setTimeout(() => {
      api<{ options: GeoTarget[] }>(`${API}/geo?q=${encodeURIComponent(term)}`).then(r => {
        if (!live) return
        setRows(r.ok ? r.data.options ?? [] : [])
        setLoading(false)
      })
    }, 250)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [q])
  const picked = new Set(value.map(geoKey))
  return (
    <div className="space-y-2">
      <div ref={box} className="relative">
        <TextInput placeholder={t('metaAds.builder.locationSearch')} aria-label={t('metaAds.builder.locations')} value={q} onChange={e => setQ(e.target.value)} />
        <Popover as="ul" open={q.trim().length >= 2 && !loading} anchor={box} placement="bottom-start" sameWidth className="rounded-lg border border-border-default bg-surface-elevated shadow-lg max-h-60 overflow-auto">
          {rows.length === 0 && <li className="px-3 py-2 text-sm text-foreground-muted">{t('metaAds.builder.noPlaces')}</li>}
          {rows.map(g => (
            <li key={geoKey(g)}>
              <button
                type="button"
                disabled={picked.has(geoKey(g))}
                className="flex w-full items-center justify-between gap-2 px-3 py-2 max-md:min-h-control text-start text-sm hover:bg-surface-secondary disabled:opacity-50"
                onClick={() => {
                  onChange([...value, g])
                  setQ('')
                  setRows([])
                }}
              >
                <span className="min-w-0 [overflow-wrap:anywhere]">{g.name}</span>
                {/* i18n-keys: controller.marketing.metaAds.builder.geoType.* */}
                <span className="shrink-0 text-xs text-foreground-muted">{t(`metaAds.builder.geoType.${g.type}`)}</span>
              </button>
            </li>
          ))}
        </Popover>
      </div>
      {value.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {value.map(g => (
            <li key={geoKey(g)} className="inline-flex items-center gap-1 rounded-full bg-surface-secondary px-2.5 py-1 text-xs">
              <span className="[overflow-wrap:anywhere]">{g.name}</span>
              <button type="button" className="text-foreground-muted hover:text-foreground" aria-label={t('metaAds.builder.removePlace', { name: g.name })} onClick={() => onChange(value.filter(x => geoKey(x) !== geoKey(g)))}>
                <X className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
