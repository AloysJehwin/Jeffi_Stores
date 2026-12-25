'use client'

import { useTranslations } from 'next-intl'

/** The open cardboard box with the running "x / y in the box". Colours are the cardboard itself, not theme chrome. */
export default function OpenBox({ packed, total, openedAt }: { packed: number; total: number; openedAt: string }) {
  const t = useTranslations('admin.packing')
  const time = new Date(openedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  return (
    <div className="flex items-center gap-6 max-md:gap-4 px-1">
      <div aria-hidden className="relative h-24 w-32 shrink-0">
        <div className="absolute inset-x-0 top-0 h-6 -skew-x-6 rounded-t-sm bg-[#c9a06a]" />
        <div className="absolute inset-x-3 bottom-0 top-4 rounded-sm border-2 border-[#a97f4a] bg-[#8f6a3a] shadow-inner" />
        <div className="absolute bottom-0 start-0 h-14 w-3 -skew-y-6 bg-[#d6ae78]" />
        <div className="absolute bottom-0 end-0 h-14 w-3 skew-y-6 bg-[#d6ae78]" />
      </div>
      <div>
        <p className="text-3xl font-semibold text-foreground">
          {packed} <span className="text-foreground-muted">/ {total}</span>
        </p>
        <p className="text-xs italic text-foreground-muted">{t('bench.inBox', { time })}</p>
      </div>
    </div>
  )
}
