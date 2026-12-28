'use client'

import { usePathname, useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import AdminSelect from '@/components/admin/AdminSelect'

/** Which country's prices the page shows; the page is made again for the one picked. */
export default function CountryPicker({ value, options }: { value: string; options: { value: string; label: string }[] }) {
  const t = useTranslations('controller.ecom')
  const router = useRouter()
  const path = usePathname()
  return (
    <div className="mt-5 max-w-xs">
      <label htmlFor="pricing-country" className="mb-1 block text-sm font-medium text-foreground">{t('pricing.book.countryLabel')}</label>
      <AdminSelect id="pricing-country" sm value={value} options={options} onChange={v => router.replace(`${path}?country=${encodeURIComponent(v)}`, { scroll: false })} />
    </div>
  )
}
