'use client'

import { useLocale, useTranslations } from 'next-intl'
import { ExternalLink, MapPinned } from 'lucide-react'
import { Badge, btnGhost, btnPrimary, ButtonRow, Field, Fields } from '@/components/admin/kit'
import MobileDetailSheet from '@/components/admin/mobile/MobileDetailSheet'
import Ltr from '@/components/ui/Ltr'
import { dateIN } from '@controller/components/admin/ecom/cells'
import { mapUrl, type ShopRow } from '@controller/lib/outreach/shops/model'
import { MailStatus } from '../mails/mail-text'
import { LANGUAGE_LABEL, maskPhone } from '../shared'
import ShopHours from './ShopHours'
import { shopPlace, siteHost, WAY_TONE } from './shop-text'

const linkCls = 'inline-flex min-h-11 items-center gap-1.5 text-accent-600 dark:text-accent-400'

/** One shop on a phone, where the list shows a card of it: what the table's columns say, and what can be done with it. */
export default function ShopSheet({ shop, onClose, moveLabel, onMove, onPreview, onCall, onWrite }: {
  shop: ShopRow | null
  onClose: () => void
  moveLabel: string
  /** Off the list or back on it. Left out for people who may only read. */
  onMove?: (s: ShopRow) => void
  onPreview?: (s: ShopRow) => void
  /** Fills the start form of a call. Only for a shop that may be called. */
  onCall?: (s: ShopRow) => void
  /** Has a mail written. Only for a shop that may get one. */
  onWrite?: (s: ShopRow) => void
}) {
  const t = useTranslations('controller.console')
  const locale = useLocale()
  // One window at a time: this one closes before the next opens.
  const then = (act: (s: ShopRow) => void) => () => {
    onClose()
    act(shop!)
  }
  const url = shop && (shop.website ?? shop.social)
  // i18n-keys: controller.console.outreach.shops.trades.*, controller.console.outreach.shops.ways.*
  return (
    <MobileDetailSheet
      open={!!shop}
      onClose={onClose}
      title={shop?.name}
      subtitle={shop && [t(`outreach.shops.trades.${shop.trade}`), shopPlace(shop)].filter(Boolean).join(' · ')}
      footer={shop && onMove && (
        <ButtonRow>
          <button type="button" onClick={then(onMove)} className={onPreview ? btnGhost : btnPrimary}>{moveLabel}</button>
          {onPreview && <button type="button" onClick={then(onPreview)} className={onCall || onWrite ? btnGhost : btnPrimary}>{t('outreach.previews.makeFor')}</button>}
          {onCall && <button type="button" onClick={then(onCall)} className={btnPrimary}>{t('outreach.shops.startCall')}</button>}
          {onWrite && <button type="button" onClick={then(onWrite)} className={btnPrimary}>{t('outreach.mails.write')}</button>}
        </ButtonRow>
      )}
    >
      {shop && (
        <div className="space-y-3 p-5">
          <Fields>
            <Field
              label={t('outreach.shops.cols.contact')}
              value={
                <span className="flex flex-wrap items-center gap-2">
                  <Badge tone={WAY_TONE[shop.way]}>{t(`outreach.shops.ways.${shop.way}`)}</Badge>
                  <span className="break-all"><Ltr>{shop.phone ? maskPhone(shop.phone) : shop.email}</Ltr></span>
                </span>
              }
            />
            {shop.mail && <Field label={t('outreach.shops.ways.mail')} value={<MailStatus mail={{ state: shop.mail }} />} />}
            {shop.seen && <Field label={t('outreach.mails.seenOn')} value={shop.seen.note} />}
            <Field label={t('outreach.shops.cols.language')} value={LANGUAGE_LABEL[shop.language] ?? shop.language} />
            {shop.address && <Field label={t('outreach.shops.cols.place')} value={shop.address} />}
            {shop.hours && <Field label={t('outreach.shops.cols.hours')} value={<ShopHours text={shop.hours} />} />}
            <Field
              label={t('outreach.shops.cols.website')}
              value={url ? <a href={url} target="_blank" rel="noopener noreferrer nofollow" className={`${linkCls} break-all`}>{siteHost(url)}<ExternalLink aria-hidden className="h-4 w-4 shrink-0" /></a> : t('outreach.shops.websiteNone')}
            />
            {shop.listedAt && <Field label={t('outreach.shops.cols.listed')} value={dateIN(shop.listedAt, locale)} />}
          </Fields>
          <a href={mapUrl(shop.ref)} target="_blank" rel="noopener noreferrer" className={`${linkCls} text-sm`}>
            <MapPinned aria-hidden className="h-4 w-4 shrink-0" />
            <span className="[overflow-wrap:anywhere]">{t('outreach.shops.openMap', { name: shop.name })}</span>
          </a>
        </div>
      )}
    </MobileDetailSheet>
  )
}
