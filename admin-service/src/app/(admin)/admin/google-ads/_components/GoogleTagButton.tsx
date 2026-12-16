'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Tag } from 'lucide-react'
import IconButton from '@/components/ui/IconButton'
import { Dialog } from '@/components/admin/kit/dialog'
import { GoogleTagFields, type GoogleTagValues } from '@/components/admin/site-controls/GoogleTagCard'

// The same settings as Site controls > Google tag & Ads; they load on this store's storefront.
export default function GoogleTagButton({ initial, isTenant }: { initial: GoogleTagValues; isTenant: boolean }) {
  const t = useTranslations('admin.core')
  const tm = useTranslations('admin.marketing')
  const [open, setOpen] = useState(false)
  const [values, setValues] = useState(initial)
  return (
    <>
      <IconButton icon={Tag} label={tm('googleAds.page.googleTag')} onClick={() => setOpen(true)} />
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={t('siteControls.googleTag.title')}
        description={t('siteControls.googleTag.description')}
      >
        <div className="space-y-5">
          <GoogleTagFields initial={values} isTenant={isTenant} onSaved={(key, value) => setValues(v => ({ ...v, [key]: value }))} />
        </div>
      </Dialog>
    </>
  )
}
