'use client'

import type { RefObject } from 'react'
import { useTranslations } from 'next-intl'
import Popover from '@/components/ui/Popover'
import type { WaQuickReply } from '@/lib/support/inbox-types'

/** Attached dropdown above the message field while "/shortcut" is typed; the field owns the keys. */
export default function SlashMenu({ anchor, items, active, onPick, onHover }: { anchor: RefObject<HTMLElement | null>; items: WaQuickReply[]; active: number; onPick: (r: WaQuickReply) => void; onHover: (i: number) => void }) {
  const t = useTranslations('admin.customers')
  return (
    <Popover as="ul" open anchor={anchor} placement="top-start" sameWidth role="listbox" aria-label={t('waThread.quick.title')} className="max-h-56 overflow-y-auto rounded-xl border border-border-default bg-surface-elevated shadow-xl p-1">
      {items.map((r, i) => (
        <li key={r.id} role="option" aria-selected={i === active}>
          <button type="button" tabIndex={-1} onMouseDown={e => e.preventDefault()} onMouseEnter={() => onHover(i)} onClick={() => onPick(r)} className={`w-full text-start rounded-lg px-2.5 py-1.5 max-md:min-h-control text-xs ${i === active ? 'bg-surface-secondary' : ''}`}>
            <span className="font-medium text-foreground">/{r.shortcut}</span>
            <span className="block truncate text-foreground-muted">{r.body}</span>
          </button>
        </li>
      ))}
    </Popover>
  )
}
