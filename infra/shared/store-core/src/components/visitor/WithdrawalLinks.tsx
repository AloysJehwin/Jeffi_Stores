'use client'

import { useTranslations } from 'next-intl'
import LocaleLink from '@/components/i18n/LocaleLink'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { LEGAL_NOTICE, isEuropeanStore } from '@/lib/legals/europe'

/** A store in Europe's footer: the withdrawal button (§ 356a BGB) and the legal notice. Nothing for other stores. */
export default function WithdrawalLinks({ linkClassName }: { linkClassName?: string }) {
  const { region } = useStoreConfig()
  const t = useTranslations('account')
  if (!isEuropeanStore(region?.country)) return null
  return (
    <>
      {/* phone-controls: keep (the footer's own link class) */}
      <LocaleLink href="/withdrawal" className={linkClassName}>
        {t('withdrawal.footerLink')}
      </LocaleLink>
      {/* phone-controls: keep (the footer's own link class) */}
      <LocaleLink href={`/legal/${LEGAL_NOTICE}`} className={linkClassName}>
        {t('withdrawal.legalNoticeLink')}
      </LocaleLink>
    </>
  )
}
