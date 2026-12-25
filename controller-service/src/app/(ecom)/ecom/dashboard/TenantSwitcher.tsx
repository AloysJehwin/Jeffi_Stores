'use client'

import { useRef, useState } from 'react'
import { Check, ChevronDown } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { SERVICE_NAME } from '@controller/lib/ecom/console-copy'
import Popover from '@/components/ui/Popover'

interface Item {
  slug: string
  display_name: string
  service_types: string[]
}

export default function TenantSwitcher({ items, value, disabled, onChange }: { items: Item[]; value: string; disabled?: boolean; onChange: (slug: string) => void }) {
  const t = useTranslations('controller.ecom')
  const reduce = useReducedMotion()
  const [open, setOpen] = useState(false)
  // Kept mounted until the list's exit animation ends.
  const [present, setPresent] = useState(false)
  if (open && !present) setPresent(true)
  const [hi, setHi] = useState(() => Math.max(0, items.findIndex(w => w.slug === value)))
  const ref = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const current = items.find(w => w.slug === value) ?? items[0]
  const single = items.length < 2

  const pick = (slug: string) => { setOpen(false); if (slug !== value) onChange(slug) }
  // The list scrolls once it is taller than the screen allows, so arrow keys keep the highlighted row in view.
  const move = (to: number) => {
    const next = Math.max(0, Math.min(items.length - 1, to))
    setHi(next)
    list.current?.children[next]?.scrollIntoView?.({ block: 'nearest' })
  }
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); move(hi + 1) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); move(hi - 1) }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open ? pick(items[hi].slug) : setOpen(true) }
    else if (e.key === 'Escape') setOpen(false)
  }
  // Each service by its own name, in nav order, as Services and the nav name them.
  // i18n-keys: controller.ecom.shared.serviceName.*
  const label = (w: Item) =>
    Object.keys(SERVICE_NAME).filter(s => w.service_types.includes(s)).map(s => t(`shared.serviceName.${s}`)).join(' + ') || t('console.workspace')

  return (
    <div ref={ref} className="relative mb-6">
      <button
        type="button"
        disabled={disabled || single}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen(o => !o)}
        onKeyDown={onKey}
        title={current.display_name}
        className="org-square w-full flex items-center gap-3 rounded-xl border border-border-default bg-surface-elevated ps-3 pe-3 py-2.5 max-md:min-h-control text-start text-sm font-semibold text-foreground transition-colors enabled:hover:border-[var(--org-gold)] disabled:opacity-100"
      >
        <span className="inline-flex shrink-0 items-center justify-center w-7 h-7 rounded-lg org-rose org-burgundy-text text-[13px] font-display font-black uppercase">{current.display_name.slice(0, 1)}</span>
        <span className="flex-1 min-w-0">
          <span className="block truncate">{current.display_name}</span>
          <span className="block truncate text-[11px] font-normal text-foreground-muted">{label(current)}</span>
        </span>
        {!single && <ChevronDown className={`w-4 h-4 shrink-0 text-foreground-muted transition-transform duration-300 motion-reduce:transition-none ${open ? 'rotate-180' : ''}`} />}
      </button>
      <Popover open={present} anchor={ref} placement="bottom-start" sameWidth onDismiss={() => setOpen(false)}>
      <AnimatePresence onExitComplete={() => setPresent(false)}>
      {open && (
        <motion.ul
          ref={list}
          role="listbox"
          initial={reduce ? false : { opacity: 0, y: -6, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -6, scale: 0.98 }}
          transition={{ duration: reduce ? 0 : 0.18 }}
          style={{ transformOrigin: 'top' }}
          className="max-h-[min(55vh,22rem)] w-full overflow-y-auto overscroll-contain rounded-xl border border-border-default bg-surface-elevated p-1 shadow-xl"
        >
          {items.map((w, i) => {
            const active = w.slug === value
            return (
              <li
                key={w.slug}
                role="option"
                aria-selected={active}
                onMouseEnter={() => setHi(i)}
                onClick={() => pick(w.slug)}
                title={w.display_name}
                className={`flex cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 max-lg:min-h-11 text-sm transition-colors ${i === hi ? 'org-sand' : ''}`}
              >
                <span className="inline-flex shrink-0 items-center justify-center w-7 h-7 rounded-lg org-rose org-burgundy-text text-[13px] font-display font-black uppercase">{w.display_name.slice(0, 1)}</span>
                <span className="flex-1 min-w-0">
                  <span className={`block truncate ${active ? 'font-semibold' : ''}`}>{w.display_name}</span>
                  <span className="block truncate text-[11px] text-foreground-muted">{label(w)}</span>
                </span>
                {active && <Check className="w-4 h-4 shrink-0 org-brown" />}
              </li>
            )
          })}
        </motion.ul>
      )}
      </AnimatePresence>
      </Popover>
    </div>
  )
}
