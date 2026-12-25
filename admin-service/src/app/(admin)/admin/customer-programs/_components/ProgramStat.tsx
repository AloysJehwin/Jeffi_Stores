'use client'

import Link from 'next/link'
import { LabelRow, sizeOf, useOwnCard } from '@/components/admin/kit/own-card'

/** A program's figure: in the program's area it draws the look chosen for it. */
export function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  const { look, attrs, valueStyle, note, icon } = useOwnCard()
  if (look?.hideSub) hint = undefined
  const cls = 'bg-surface-elevated rounded-xl border border-border-default p-4 min-w-0'
  const body = (
    <>
      <LabelRow icon={icon}>
        <p className="text-xs font-medium text-foreground-muted uppercase tracking-wide">
          {label}
          {note}
        </p>
      </LabelRow>
      <p className={`mt-1 ${sizeOf(look, ['text-base sm:text-lg', 'text-lg sm:text-xl', 'text-xl sm:text-2xl'])} font-bold tabular-nums text-foreground break-words sm:truncate`} style={valueStyle} title={value}>
        {value}
      </p>
      {hint && <p className="mt-0.5 text-xs text-foreground-secondary">{hint}</p>}
      {look?.after}
    </>
  )
  return look?.href ? (
    <Link {...attrs} href={look.href} className={`block ${cls} hover:border-accent-400 transition-colors`}>
      {body}
    </Link>
  ) : (
    <div {...attrs} className={cls}>
      {body}
    </div>
  )
}
