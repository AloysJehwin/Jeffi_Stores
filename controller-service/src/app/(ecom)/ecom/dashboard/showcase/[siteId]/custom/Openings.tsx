'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { ExternalLink, Loader2 } from 'lucide-react'
import { Card } from '../../../_components/Card'
import { Segmented } from '../../../../_ui'
import { primaryBtn, secondaryBtn } from '../../../../onboard/ui'
import { customPreviewUrl } from './api'
import DesignFrame, { type FrameKind } from './DesignFrame'

// The two openings made from the owner's wishes, side by side as a phone or a computer shows them; the one chosen
// sets the style the rest of the page is made in.

export default function Openings({ siteId, tenantSlug, openings, busy, onChoose }: {
  siteId: string
  tenantSlug: string
  openings: { name: string; idea: string }[]
  busy: number | null
  onChoose: (index: number) => void
}) {
  const t = useTranslations('controller.ecom.showcaseCustom')
  const [kind, setKind] = useState<FrameKind>('phone')
  return (
    <Card title={t('openings.heading')} zari>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 flex-1 text-sm text-foreground-secondary">{t('openings.note')}</p>
        <Segmented ariaLabel={t('frame.label')} value={kind} onChange={setKind} size="sm"
          options={[{ value: 'phone', label: t('frame.phone') }, { value: 'computer', label: t('frame.computer') }]} />
      </div>
      <div className="mt-5 grid gap-5 md:grid-cols-2">
        {openings.map((o, i) => {
          const href = customPreviewUrl(siteId, tenantSlug, { opening: i })
          return (
            <div key={i} className="flex min-w-0 flex-col gap-3 rounded-2xl border border-border-default p-4 max-md:p-3">
              <DesignFrame src={customPreviewUrl(siteId, tenantSlug, { opening: i }, true)} title={o.name} kind={kind} />
              <div className="min-w-0 flex-1 space-y-1 break-words">
                <p className="text-xs font-medium text-foreground-muted">{t('openings.label', { n: i + 1 })}</p>
                <p className="font-semibold text-foreground">{o.name}</p>
                <p className="text-sm text-foreground-secondary">{o.idea}</p>
              </div>
              <div className="flex flex-wrap justify-end gap-2">
                <a href={href} target="_blank" rel="noopener noreferrer" className={secondaryBtn}>
                  {t('openings.see')} <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden />
                </a>
                <button type="button" onClick={() => onChoose(i)} disabled={busy !== null} className={primaryBtn}>
                  {busy === i && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />} {t('openings.choose')}
                </button>
              </div>
            </div>
          )
        })}
      </div>
    </Card>
  )
}
