'use client'

import { useTranslations } from 'next-intl'
import { Share2 } from 'lucide-react'
import { fieldInput, fieldLabel, secondaryBtn } from '../../onboard/ui'
import CopyButton from '../api-keys/CopyButton'

// The owner's referral link with its copy and WhatsApp share buttons. The link and the share URL come from the server.
export default function ReferClient({ link, waHref }: { link: string; waHref: string }) {
  const t = useTranslations('controller.ecom')
  return (
    <div>
      <label htmlFor="referral-link" className={fieldLabel}>{t('refer.linkLabel')}</label>
      <input id="referral-link" readOnly value={link} onFocus={e => e.currentTarget.select()} className={`${fieldInput} font-mono`} />
      <div className="mt-3 flex flex-wrap gap-2">
        <CopyButton value={link} label={t('refer.copy')} copiedLabel={t('refer.copied')} className="ecom-accent-bg !text-sm text-white" />
        <a href={waHref} target="_blank" rel="noopener noreferrer" className={`${secondaryBtn} min-h-11 max-md:min-h-control`}>
          <Share2 className="h-4 w-4" aria-hidden />
          {t('refer.whatsapp')}
        </a>
      </div>
    </div>
  )
}
