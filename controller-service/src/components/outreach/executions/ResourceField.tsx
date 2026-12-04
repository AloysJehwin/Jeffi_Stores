'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { api, inputCls } from '@/components/admin/kit/core'
import IconButton from '@/components/ui/IconButton'
import { EXEC_API } from './types'

type StoreOpt = { id: string; slug: string; name: string; status: string; ownerEmail: string | null }
type OwnerOpt = { id: string; name: string | null; email: string; phoneLast4: string | null; phoneVerified: boolean }
type Mode = 'list' | 'id'

/** n8n-style resource locator: pick from a searchable list, or type the id / email / phone. */
export default function ResourceField({ kind, label, ariaLabel, value, onChange, tenant, disabled, invalid }: { kind: 'store' | 'owner'; label: string; ariaLabel: string; value: string; onChange: (v: string) => void; tenant?: string; disabled?: boolean; invalid?: boolean }) {
  const [mode, setMode] = useState<Mode>(value ? 'id' : 'list')
  const idLabel = kind === 'store' ? 'By ID' : 'By email or phone'
  return (
    <div className="flex items-start gap-1">
      <select aria-label={`${ariaLabel} mode`} title={label} disabled={disabled} value={mode} onChange={e => setMode(e.target.value as Mode)} className={`${inputCls} !w-auto shrink-0 !px-1.5 text-xs`}>
        <option value="list">From list</option>
        <option value="id">{idLabel}</option>
      </select>
      <div className="min-w-0 flex-1">
        {mode === 'id' ? (
          <input
            aria-label={ariaLabel}
            className={`${inputCls} ${invalid ? '!border-red-500' : ''}`}
            placeholder={kind === 'store' ? 'Store id or slug (or exact name)' : 'Email or phone'}
            disabled={disabled}
            value={value}
            onChange={e => onChange(e.target.value)}
          />
        ) : kind === 'store' ? (
          <StorePicker ariaLabel={ariaLabel} value={value} onChange={onChange} disabled={disabled} invalid={invalid} />
        ) : (
          <OwnerPicker ariaLabel={ariaLabel} value={value} onChange={onChange} tenant={tenant} disabled={disabled} invalid={invalid} />
        )}
      </div>
    </div>
  )
}

type PickerProps = { ariaLabel: string; value: string; onChange: (v: string) => void; disabled?: boolean; invalid?: boolean }

/** Dropdown shell: closes on outside click; the caller supplies the input and the options. */
function useOutside(open: boolean, close: () => void) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const away = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) close()
    }
    document.addEventListener('mousedown', away)
    return () => document.removeEventListener('mousedown', away)
  }, [open, close])
  return box
}

const optCls = (on: boolean, off?: boolean) => `w-full text-left px-3 py-2 ${on ? 'bg-surface-secondary' : ''} ${off ? 'opacity-50 cursor-not-allowed' : ''}`
const listCls = 'absolute z-20 left-0 right-0 mt-1 max-h-72 overflow-y-auto rounded-lg border border-border-default bg-surface-elevated shadow-lg'

function nav(e: React.KeyboardEvent, n: number, active: number, setActive: (f: (a: number) => number) => void, open: boolean, setOpen: (o: boolean) => void, pick: (i: number) => void) {
  if (e.key === 'ArrowDown') {
    e.preventDefault()
    setOpen(true)
    setActive(a => Math.min(a + 1, Math.max(n - 1, 0)))
  } else if (e.key === 'ArrowUp') {
    e.preventDefault()
    setActive(a => Math.max(a - 1, 0))
  } else if (e.key === 'Enter') {
    if (open && n > 0 && active < n) {
      e.preventDefault()
      pick(active)
    }
  } else if (e.key === 'Escape') setOpen(false)
}

function StorePicker({ ariaLabel, value, onChange, disabled, invalid }: PickerProps) {
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const [items, setItems] = useState<StoreOpt[]>([])
  const [loading, setLoading] = useState(false)
  const [active, setActive] = useState(0)
  const [picked, setPicked] = useState<StoreOpt | null>(null)
  const listId = useId()
  const box = useOutside(open, () => setOpen(false))
  const shown = picked && picked.id === value ? picked : null

  useEffect(() => {
    if (!open) return
    let dead = false
    const t = setTimeout(async () => {
      setLoading(true)
      const { ok, data } = await api<{ stores?: StoreOpt[] }>(`${EXEC_API}/lookup?kind=store&q=${encodeURIComponent(q.trim())}`)
      if (dead) return
      setItems(ok ? (data.stores ?? []) : [])
      setActive(0)
      setLoading(false)
    }, q ? 300 : 0)
    return () => {
      dead = true
      clearTimeout(t)
    }
  }, [q, open])

  const choose = (s: StoreOpt) => {
    setPicked(s)
    setQ('')
    setOpen(false)
    onChange(s.id)
  }
  const clear = () => {
    setPicked(null)
    setQ('')
    onChange('')
  }

  return (
    <div ref={box} className="relative">
      <div className="relative">
        <input
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-label={ariaLabel}
          className={`${inputCls} ${shown ? 'pr-8' : ''} ${invalid ? '!border-red-500' : ''}`}
          placeholder="Search stores by name, slug or owner email"
          disabled={disabled}
          value={shown ? `${shown.name} · ${shown.slug}` : q}
          readOnly={!!shown}
          onChange={e => {
            setQ(e.target.value)
            setOpen(true)
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={e => nav(e, items.length, active, setActive, open, setOpen, i => choose(items[i]))}
        />
        {value && !disabled && (
          <span className="absolute right-1 top-1/2 -translate-y-1/2">
            <IconButton icon={X} label={`Clear ${ariaLabel}`} size="sm" onClick={clear} />
          </span>
        )}
      </div>
      {open && !shown && (
        <ul id={listId} role="listbox" className={listCls}>
          {loading && items.length === 0 && <li className="px-3 py-2 text-xs text-foreground-muted">Searching...</li>}
          {!loading && items.length === 0 && <li className="px-3 py-2 text-xs text-foreground-muted">No stores found.</li>}
          {items.map((s, i) => (
            <li key={s.id} role="option" aria-selected={i === active}>
              <button type="button" onMouseEnter={() => setActive(i)} onClick={() => choose(s)} className={optCls(i === active)}>
                <span className="flex items-center gap-2">
                  <span title={s.name} className="truncate text-sm font-medium text-foreground">{s.name}</span>
                  <span className="shrink-0 text-[11px] text-foreground-muted">{s.slug}</span>
                  <span className="ml-auto shrink-0 rounded bg-surface-secondary px-1.5 py-0.5 text-[10px] text-foreground-muted">{s.status}</span>
                </span>
                {s.ownerEmail && <span title={s.ownerEmail} className="block truncate text-xs text-foreground-muted">{s.ownerEmail}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function OwnerPicker({ ariaLabel, value, onChange, tenant, disabled, invalid }: PickerProps & { tenant?: string }) {
  const [open, setOpen] = useState(false)
  const [owners, setOwners] = useState<OwnerOpt[]>([])
  const [err, setErr] = useState('')
  const [loading, setLoading] = useState(false)
  const [active, setActive] = useState(0)
  const listId = useId()
  const box = useOutside(open, () => setOpen(false))
  const t = (tenant ?? '').trim()

  useEffect(() => {
    setOwners([])
    setErr('')
  }, [t])

  useEffect(() => {
    if (!open || !t) return
    let dead = false
    setLoading(true)
    api<{ owners?: OwnerOpt[] }>(`${EXEC_API}/lookup?kind=owner&tenant=${encodeURIComponent(t)}`).then(({ ok, data }) => {
      if (dead) return
      setOwners(ok ? (data.owners ?? []) : [])
      setErr(ok ? '' : data.error || 'Could not load the store owners')
      setActive(0)
      setLoading(false)
    })
    return () => {
      dead = true
    }
  }, [open, t])

  const choose = (o: OwnerOpt) => {
    if (!o.phoneVerified) return
    setOpen(false)
    onChange(o.email)
  }

  return (
    <div ref={box} className="relative">
      <div className="relative">
        <input
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-label={ariaLabel}
          className={`${inputCls} ${value ? 'pr-8' : ''} ${invalid || err ? '!border-red-500' : ''}`}
          placeholder={t ? 'Default: first owner' : 'Pick the store first'}
          disabled={disabled || !t}
          readOnly
          value={value}
          onClick={() => setOpen(true)}
          onFocus={() => setOpen(true)}
          onKeyDown={e => nav(e, owners.length, active, setActive, open, setOpen, i => choose(owners[i]))}
        />
        {value && !disabled && (
          <span className="absolute right-1 top-1/2 -translate-y-1/2">
            <IconButton icon={X} label={`Clear ${ariaLabel}`} size="sm" onClick={() => onChange('')} />
          </span>
        )}
      </div>
      {err && <p className="mt-1 text-xs text-red-600 dark:text-red-400">{err}</p>}
      {open && t && !err && (
        <ul id={listId} role="listbox" className={listCls}>
          {loading && owners.length === 0 && <li className="px-3 py-2 text-xs text-foreground-muted">Loading owners...</li>}
          {!loading && owners.length === 0 && <li className="px-3 py-2 text-xs text-foreground-muted">No owners found.</li>}
          {owners.map((o, i) => (
            <li key={o.id} role="option" aria-selected={i === active} aria-disabled={!o.phoneVerified}>
              <button type="button" disabled={!o.phoneVerified} onMouseEnter={() => setActive(i)} onClick={() => choose(o)} className={optCls(i === active, !o.phoneVerified)}>
                <span className="flex items-center gap-2">
                  <span className="truncate text-sm font-medium text-foreground">{o.name || o.email}</span>
                  {o.phoneLast4 && <span className="ml-auto shrink-0 text-[11px] text-foreground-muted">{`••••${o.phoneLast4}`}</span>}
                </span>
                <span className="block truncate text-xs text-foreground-muted">{o.email}</span>
                {!o.phoneVerified && <span className="block text-[11px] text-red-600 dark:text-red-400">No verified phone</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
