'use client'

import { useRef, useState, type KeyboardEvent } from 'react'
import { useTranslations } from 'next-intl'
import { TextInput } from '@/components/admin/kit/form'
import Popover from '@/components/ui/Popover'
import { ADDON_DEFAULT_SAC, sacSuggestionsFor, type SacKind } from '@/lib/catalog/product-addons-shared'

/** SAC code input with the common codes attached as a dropdown; picking one also sets its GST rate. */
export default function SacField({
  id,
  kind,
  name,
  value,
  disabled,
  onChange,
  onPick,
}: {
  id: string
  kind: SacKind
  name: string
  value: string
  disabled?: boolean
  onChange: (code: string) => void
  onPick: (code: string, rate: number) => void
}) {
  const t = useTranslations('admin.commerce')
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const [hi, setHi] = useState(0)
  const exact = sacSuggestionsFor(kind, name).some(x => x.code === value.trim())
  const list = sacSuggestionsFor(kind, name, exact ? '' : value)
  const pick = (i: number) => {
    const x = list[i]
    if (!x) return
    onPick(x.code, x.rate)
    setOpen(false)
  }
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      setOpen(true)
      setHi(h => (list.length ? (h + (e.key === 'ArrowDown' ? 1 : list.length - 1)) % list.length : 0))
    } else if (e.key === 'Enter' && open && list[hi]) {
      e.preventDefault()
      pick(hi)
    } else if (e.key === 'Escape') setOpen(false)
  }
  return (
    <div ref={box} className="relative">
      <TextInput
        id={id}
        role="combobox"
        aria-expanded={open && list.length > 0}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        autoComplete="off"
        value={value}
        disabled={disabled}
        maxLength={20}
        placeholder={ADDON_DEFAULT_SAC}
        onFocus={() => {
          setHi(0)
          setOpen(true)
        }}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        onKeyDown={onKey}
        onChange={e => {
          onChange(e.target.value)
          setHi(0)
          setOpen(true)
        }}
      />
      <Popover as="ul" open={open && list.length > 0} anchor={box} placement="bottom-start" sameWidth id={`${id}-list`} role="listbox" aria-label={t('productAddons.sacSuggestions')} className="max-h-[280px] min-w-[18rem] overflow-y-auto rounded-lg border border-border-default bg-surface-elevated py-1 shadow-xl">
          {list.map((x, i) => (
            <li key={x.code} role="option" aria-selected={x.code === value.trim()}>
              <button
                type="button"
                tabIndex={-1}
                onMouseDown={e => e.preventDefault()}
                onClick={() => pick(i)}
                onMouseEnter={() => setHi(i)}
                className={`w-full px-3 py-2 max-md:min-h-control text-start text-sm ${i === hi ? 'bg-accent-50 text-accent-700 dark:bg-accent-900/20 dark:text-accent-300' : 'text-foreground-secondary'}`}
              >
                <span className="flex items-baseline justify-between gap-3">
                  <span className="font-mono font-semibold">{x.code}</span>
                  <span className="shrink-0 text-xs">{t('productAddons.gstSlab', { rate: x.rate })}</span>
                </span>
                {/* i18n-keys: admin.commerce.productAddons.sacCodes.* */}
                <span className="block text-xs text-foreground-muted">{t(`productAddons.sacCodes.${x.code}`)}</span>
              </button>
            </li>
          ))}
      </Popover>
    </div>
  )
}
