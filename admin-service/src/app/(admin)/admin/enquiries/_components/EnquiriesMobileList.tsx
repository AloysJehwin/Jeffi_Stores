'use client'

import { useState } from 'react'
import { ExternalLink, Phone } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { StatusBadge } from '@/components/admin/kit'
import { badgeCls } from '@/components/admin/kit/tones'
import MobileActionSheet, { type MobileAction } from '@/components/admin/mobile/MobileActionSheet'
import MobileListCard from '@/components/admin/mobile/MobileListCard'
import Ltr from '@/components/ui/Ltr'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { sourceName } from '@/lib/enquiries/sources'
import { phoneLinks } from '@/lib/showcase/phone'
import { enquiryStatus } from '../_status'
import type { EnquiryListRow } from './EnquiriesTable'

export default function EnquiriesMobileList({ rows }: { rows: EnquiryListRow[] }) {
  const t = useTranslations('admin.customers')
  const sf = useStoreFormatters()
  const statuses = enquiryStatus(t)
  const [selected, setSelected] = useState<EnquiryListRow | null>(null)
  const nameOf = (r: EnquiryListRow) => r.buyer_name || r.buyer_company || r.buyer_phone || t('enquiries.unknownBuyer')

  const actions = (r: EnquiryListRow): MobileAction[] => {
    const tel = r.buyer_phone ? phoneLinks(r.buyer_phone).tel : ''
    return [
      { key: 'view', label: t('enquiries.view'), icon: <ExternalLink className="h-4 w-4" />, href: r.href },
      ...(tel ? [{ key: 'call', label: t('enquiries.call'), icon: <Phone className="h-4 w-4" />, onSelect: () => window.location.assign(tel) }] : []),
    ]
  }

  return (
    <div className="space-y-3 md:hidden">
      {rows.map(r => {
        const name = nameOf(r)
        return (
          <MobileListCard key={r.id} ownId={r.id} href={r.href} name={name} ariaLabel={t('enquiries.openFor', { name })} onTap={() => setSelected(r)}>
            <p className="truncate text-sm font-semibold text-foreground">{r.product || t('enquiries.noProduct')}</p>
            <p className="mt-1 truncate text-sm text-foreground">{r.buyer_name || r.buyer_company ? name : <Ltr>{name}</Ltr>}</p>
            <p className="mt-0.5 truncate text-xs text-foreground-muted">{[r.quantity && t('enquiries.quantity', { quantity: r.quantity }), r.buyer_city, r.buyer_state].filter(Boolean).join(' · ')}</p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <StatusBadge status={r.status} map={statuses} />
              {r.waiting && <span className={badgeCls('red')}>{t('enquiries.waiting')}</span>}
              <span className="ms-auto text-xs text-foreground-muted">{sourceName(r.source)} · {sf.dateTime(r.received_at)}</span>
            </div>
          </MobileListCard>
        )
      })}
      <MobileActionSheet open={!!selected} onClose={() => setSelected(null)} title={selected ? nameOf(selected) : undefined} actions={selected ? actions(selected) : []} />
    </div>
  )
}
