'use client'

import { useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { useTranslations } from 'next-intl'
import Ltr from '@/components/ui/Ltr'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { sourceName, type EnquirySource } from '@/lib/enquiries/sources'

function CopyButton({ value, label }: { value: string; label: string }) {
  const [done, setDone] = useState(false)
  const copy = () =>
    void navigator.clipboard?.writeText(value).then(() => {
      setDone(true)
      setTimeout(() => setDone(false), 1500)
    })
  return (
    <button type="button" onClick={copy} className="control-md border border-border-default bg-surface-elevated text-foreground hover:bg-surface-secondary">
      {done ? <Check className="h-4 w-4 text-green-600" /> : <Copy className="h-4 w-4" />}
      {label}
    </button>
  )
}

/** The address the site calls, and for JustDial the words to send its staff. */
export default function SourceAddress({ source, address, oldUntil }: { source: EnquirySource; address: string; oldUntil: string | null }) {
  const t = useTranslations('admin.customers')
  const sf = useStoreFormatters()
  const store = useStoreConfig().identity.name
  const text = t('enquiries.setup.justdialText', { address, store })
  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <p className="text-xs font-medium text-foreground-secondary">{t('enquiries.setup.address', { source: sourceName(source) })}</p>
        <code className="block rounded-lg bg-surface-secondary px-3 py-2 text-xs text-foreground [overflow-wrap:anywhere]">
          <Ltr>{address}</Ltr>
        </code>
        <p className="text-xs text-foreground-muted">
          {t('enquiries.setup.addressHint')} {oldUntil && t('enquiries.setup.oldAddress', { date: sf.dateTime(oldUntil) })}
        </p>
        <CopyButton value={address} label={t('enquiries.setup.copyAddress')} />
      </div>
      {source === 'justdial' && (
        <div className="space-y-2">
          <p className="text-xs font-medium text-foreground-secondary">{t('enquiries.setup.text')}</p>
          <p className="whitespace-pre-line rounded-lg bg-surface-secondary px-3 py-2 text-sm text-foreground [overflow-wrap:anywhere]">{text}</p>
          <CopyButton value={text} label={t('enquiries.setup.copyText')} />
        </div>
      )}
    </div>
  )
}
