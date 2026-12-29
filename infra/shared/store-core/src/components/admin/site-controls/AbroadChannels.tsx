import { useTranslations } from 'next-intl'
import { FullSpan, ToggleControl } from './controls'

type Channel = 'sms' | 'whatsapp'

/** SMS and WhatsApp in Site Controls outside India: a switch for each channel the store has a number of its own on,
 *  else why there is none. `smsTo` names the countries its SMS number serves. */
export default function AbroadChannels({ smsTo, whatsapp, on, locks }: {
  smsTo: string | null
  whatsapp: boolean
  on: Record<Channel, boolean>
  locks: Partial<Record<Channel, string | null>>
}) {
  // i18n-keys: admin.core.siteControls.messagingLocks.*
  const t = useTranslations('admin.core')
  const lock = (channel: Channel) => ({ locked: !!locks[channel], lockedHint: locks[channel] ? t(`siteControls.messagingLocks.${locks[channel]}`) : undefined })
  if (!smsTo && !whatsapp) {
    return (
      <FullSpan>
        <p className="text-xs text-foreground-muted">{t('siteControls.region.messaging')}</p>
      </FullSpan>
    )
  }
  return (
    <>
      {smsTo && (
        <FullSpan>
          <ToggleControl
            settingKey="feature_sms_enabled"
            label={t('siteControls.notifications.sms')}
            hint={t('siteControls.region.smsHint', { countries: smsTo })}
            initial={on.sms}
            {...lock('sms')}
          />
        </FullSpan>
      )}
      {whatsapp && (
        <FullSpan>
          <ToggleControl
            settingKey="feature_whatsapp_enabled"
            label={t('siteControls.notifications.whatsapp')}
            hint={t('siteControls.region.whatsappHint')}
            initial={on.whatsapp}
            {...lock('whatsapp')}
          />
        </FullSpan>
      )}
    </>
  )
}
