'use client'

import { useState, ReactNode, useEffect, useId } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useToast } from '@/contexts/ToastContext'
import Toggle from '@/components/ui/Toggle'
import AdminSelect from '@/components/admin/AdminSelect'
import AnchorLink from '@/components/admin/anchors/AnchorLink'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import AIEnrichButton from '@/components/admin/AIEnrichButton'

// Shared auto-save form primitives for the Site Controls page. Each field saves
// to PATCH /api/admin/settings on blur (text/number) or on change (toggle),
// mirroring DeliverySettingsForm's pattern.

async function patchSetting(key: string, value: string | number | boolean, onRefused?: (reason: string) => void): Promise<boolean> {
  const res = await fetch('/api/admin/settings', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({
      key,
      value: typeof value === 'boolean' ? (value ? 'true' : 'false') : String(value),
    }),
  })
  if (!res.ok && onRefused) {
    try {
      const { error } = await res.json()
      if (typeof error === 'string') onRefused(error)
    } catch {
      // no body: the caller's generic message
    }
  }
  return res.ok
}

/** Always-open settings section (title, description, controls), in the shared Section style. */
export function SectionCard({
  title,
  description,
  children,
  columns,
}: {
  title: string
  description?: string
  children: ReactNode
  columns?: boolean
}) {
  return (
    <section data-anchor="section" data-card="" className="bg-surface-elevated border border-border-default rounded-xl p-4 sm:p-5">
      <div className="group/anchor mb-4">
        <h2 className="text-sm font-semibold text-foreground uppercase tracking-wide">
          {title}
          <AnchorLink label={title} />
        </h2>
        {description && <p className="text-xs text-foreground-muted mt-1">{description}</p>}
      </div>
      <div className={columns ? 'grid grid-cols-1 lg:grid-cols-2 gap-x-8 gap-y-5 max-md:gap-y-4' : 'space-y-5 max-md:space-y-4'}>{children}</div>
    </section>
  )
}

/** Wrap a control so it spans the full row inside a `columns` SectionCard (e.g. toggles, textareas, uploaders, dividers). */
export function FullSpan({ children }: { children: ReactNode }) {
  return <div className="lg:col-span-2">{children}</div>
}

export function TextControl({
  settingKey,
  label,
  hint,
  initial,
  placeholder,
  type = 'text',
  refreshOnSave,
  ai,
}: {
  settingKey: string
  label: string
  hint?: string
  initial: string
  placeholder?: string
  type?: string
  /** Re-render the page after a save, for fields that lock or unlock others. */
  refreshOnSave?: boolean
  /** Customer-facing copy: show the AI sparkle; an AI edit saves straight away. */
  ai?: { context: string; maxLength?: number }
}) {
  const router = useRouter()
  const { showToast } = useToast()
  const canWrite = useCanWrite('settings:write')
  const t = useTranslations('admin.core')
  const tc = useTranslations('common')
  const [value, setValue] = useState(initial)
  const [saving, setSaving] = useState(false)
  const [dirty, setDirty] = useState(false)
  const id = useId()

  async function persist(next: string) {
    setSaving(true)
    let refused = ''
    const ok = await patchSetting(settingKey, next, r => (refused = r))
    setSaving(false)
    setDirty(false)
    showToast(ok ? tc('status.saved') : refused || t('siteControls.toast.saveFailed'), ok ? 'success' : 'error')
    if (ok && refreshOnSave) router.refresh()
  }

  async function save() {
    if (dirty) await persist(value)
  }

  const field = (
    <input
      id={id}
      aria-labelledby={`${id}-label`}
      aria-describedby={hint ? `${id}-hint` : undefined}
      type={type}
      value={value}
      placeholder={placeholder}
      onChange={e => {
        setValue(e.target.value)
        setDirty(true)
      }}
      onBlur={save}
      disabled={saving || !canWrite}
      className={`w-full px-3 h-control text-sm border border-border-secondary rounded-lg bg-surface text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500 disabled:opacity-60${ai ? ' pe-8' : ''}`}
    />
  )

  return (
    <div data-anchor="field">
      <label htmlFor={id} className="flex items-baseline gap-2 max-md:flex-wrap max-md:gap-y-0 [@media(hover:none)]:flex-wrap [@media(hover:none)]:gap-y-0 mb-1 min-w-0">
        <span id={`${id}-label`} className="text-sm font-medium text-foreground shrink-0">{label}</span>
        {hint && <span id={`${id}-hint`} title={hint} className="text-xs text-foreground-muted truncate max-md:whitespace-normal [@media(hover:none)]:whitespace-normal">{hint}</span>}
      </label>
      {ai ? (
        <AIEnrichButton
          fieldLabel={label}
          value={value}
          onChange={v => {
            setValue(v)
            void persist(v)
          }}
          scope="settings:write"
          context={ai.context}
          maxLength={ai.maxLength}
          write
        >
          {field}
        </AIEnrichButton>
      ) : (
        field
      )}
    </div>
  )
}

export function TextAreaControl({
  settingKey,
  label,
  hint,
  initial,
  rows = 4,
  ai,
}: {
  settingKey: string
  label: string
  hint?: string
  initial: string
  rows?: number
  /** Customer-facing copy: show the AI sparkle; an AI edit saves straight away. */
  ai?: { context: string; maxLength?: number }
}) {
  const { showToast } = useToast()
  const canWrite = useCanWrite('settings:write')
  const t = useTranslations('admin.core')
  const tc = useTranslations('common')
  const [value, setValue] = useState(initial)
  const [saving, setSaving] = useState(false)
  const [dirty, setDirty] = useState(false)
  const id = useId()

  async function persist(next: string) {
    setSaving(true)
    const ok = await patchSetting(settingKey, next)
    setSaving(false)
    setDirty(false)
    showToast(ok ? tc('status.saved') : t('siteControls.toast.saveFailed'), ok ? 'success' : 'error')
  }

  async function save() {
    if (dirty) await persist(value)
  }

  const field = (
    <textarea
      id={id}
      aria-labelledby={`${id}-label`}
      aria-describedby={hint ? `${id}-hint` : undefined}
      value={value}
      rows={rows}
      onChange={e => {
        setValue(e.target.value)
        setDirty(true)
      }}
      onBlur={save}
      disabled={saving || !canWrite}
      className={`w-full px-3 py-2 text-sm border border-border-secondary rounded-lg bg-surface text-foreground focus:outline-none focus:ring-2 focus:ring-accent-500 disabled:opacity-60 resize-y${ai ? ' pe-8' : ''}`}
    />
  )

  return (
    <div data-anchor="field">
      <label htmlFor={id} className="flex items-baseline gap-2 max-md:flex-wrap max-md:gap-y-0 [@media(hover:none)]:flex-wrap [@media(hover:none)]:gap-y-0 mb-1 min-w-0">
        <span id={`${id}-label`} className="text-sm font-medium text-foreground shrink-0">{label}</span>
        {hint && <span id={`${id}-hint`} title={hint} className="text-xs text-foreground-muted truncate max-md:whitespace-normal [@media(hover:none)]:whitespace-normal">{hint}</span>}
      </label>
      {ai ? (
        <AIEnrichButton
          fieldLabel={label}
          value={value}
          onChange={v => {
            setValue(v)
            void persist(v)
          }}
          scope="settings:write"
          context={ai.context}
          maxLength={ai.maxLength}
          multiline
          write
        >
          {field}
        </AIEnrichButton>
      ) : (
        field
      )}
    </div>
  )
}

export function NumberControl({
  settingKey,
  label,
  hint,
  initial,
  prefix,
  suffix,
  min = 0,
  max,
  step = 1,
  allowEmpty = false,
}: {
  settingKey: string
  label: string
  hint?: string
  initial: number | null
  prefix?: string
  suffix?: string
  min?: number
  max?: number
  step?: number
  /** Blank is a value of its own ("no limit"), saved as ''. */
  allowEmpty?: boolean
}) {
  const { showToast } = useToast()
  const canWrite = useCanWrite('settings:write')
  const t = useTranslations('admin.core')
  const tc = useTranslations('common')
  // Held as a string so the field can be genuinely empty while typing. Coercing to a number
  // here would re-render a 0 the moment the last digit is deleted, making it unclearable.
  const [value, setValue] = useState<string>(String(initial ?? ''))
  const [saved, setSaved] = useState<string>(String(initial ?? ''))
  const [saving, setSaving] = useState(false)
  const [dirty, setDirty] = useState(false)
  const id = useId()

  async function save() {
    const blank = value.trim() === ''
    if (blank && !allowEmpty) {
      setValue(saved)
      setDirty(false)
      return
    }
    if (!dirty) return
    const parsed = blank ? '' : parseFloat(value)
    if (parsed !== '' && !Number.isFinite(parsed)) {
      setValue(saved)
      setDirty(false)
      return
    }
    setSaving(true)
    const ok = await patchSetting(settingKey, parsed)
    setSaving(false)
    setDirty(false)
    if (ok) {
      setValue(String(parsed))
      setSaved(String(parsed))
    } else {
      setValue(saved)
    }
    showToast(ok ? tc('status.saved') : t('siteControls.toast.saveFailed'), ok ? 'success' : 'error')
  }

  return (
    <div data-anchor="field">
      <label htmlFor={id} className={`flex items-baseline gap-2 max-md:flex-wrap max-md:gap-y-0 [@media(hover:none)]:flex-wrap [@media(hover:none)]:gap-y-0 ${allowEmpty ? 'flex-wrap gap-y-0' : ''} mb-1 min-w-0`}>
        <span className="text-sm font-medium text-foreground shrink-0">{label}</span>
        {hint && <span id={`${id}-hint`} title={hint} className={`text-xs text-foreground-muted max-md:whitespace-normal [@media(hover:none)]:whitespace-normal ${allowEmpty ? '' : 'truncate'}`}>{hint}</span>}
      </label>
      <div className="relative max-w-xs">
        {prefix && (
          <span className="absolute start-3 top-1/2 -translate-y-1/2 text-foreground-secondary text-sm">{prefix}</span>
        )}
        <input
          type="number"
          min={min}
          max={max}
          step={step}
          value={value}
          id={id}
          aria-label={label}
          aria-describedby={hint ? `${id}-hint` : undefined}
          onChange={e => {
            setValue(e.target.value)
            setDirty(true)
          }}
          onBlur={save}
          disabled={saving || !canWrite}
          className={`w-full ${prefix ? 'ps-7' : 'ps-3'} ${suffix ? 'pe-12' : 'pe-3'} h-control text-sm border border-border-secondary rounded-lg bg-surface text-foreground focus:outline-none focus:ring-2 focus:ring-accent-500 disabled:opacity-60`}
        />
        {suffix && (
          <span className="absolute end-3 top-1/2 -translate-y-1/2 text-foreground-secondary text-sm">{suffix}</span>
        )}
      </div>
    </div>
  )
}

export function ToggleControl({
  settingKey,
  label,
  hint,
  initial,
  locked,
  lockedHint,
  refreshOnSave,
  stacked,
}: {
  settingKey: string
  label: string
  hint?: string
  initial: boolean
  locked?: boolean
  lockedHint?: string
  /** Re-render the page after a save, for toggles that lock or unlock others. */
  refreshOnSave?: boolean
  /** Label and hint on the lines above the switch. */
  stacked?: boolean
}) {
  const router = useRouter()
  const { showToast } = useToast()
  const canWrite = useCanWrite('settings:write')
  const t = useTranslations('admin.core')
  const tc = useTranslations('common')
  const [checked, setChecked] = useState(initial)
  const [saving, setSaving] = useState(false)

  async function onChange(next: boolean) {
    if (locked) return
    setChecked(next)
    setSaving(true)
    let refused = ''
    const ok = await patchSetting(settingKey, next, r => (refused = r))
    setSaving(false)
    if (!ok) {
      setChecked(!next)
      showToast(refused || t('siteControls.toast.saveFailed'), 'error')
    } else {
      showToast(tc('status.saved'), 'success')
      if (refreshOnSave) router.refresh()
    }
  }

  const note = locked && lockedHint ? (
    <p className="text-xs text-foreground-muted mt-0.5">{lockedHint}</p>
  ) : (
    hint && <p className="text-xs text-foreground-muted mt-0.5">{hint}</p>
  )
  if (stacked)
    return (
      <div data-list-card="" className={`p-4 bg-surface-secondary rounded-lg border border-border-default ${locked || !canWrite ? 'opacity-60' : ''}`}>
        <span className="block text-sm font-semibold text-foreground">{label}</span>
        {note}
        <div className="mt-3">
          <Toggle checked={checked} onChange={onChange} ariaLabel={label} disabled={saving || !!locked || !canWrite} />
        </div>
      </div>
    )
  return (
    <div
      data-anchor="field"
      data-list-card=""
      className={`flex items-center justify-between gap-3 p-4 bg-surface-secondary rounded-lg border border-border-default ${locked || !canWrite ? 'opacity-60' : ''}`}
    >
      <div className="min-w-0">
        <p className="text-sm font-semibold text-foreground">{label}</p>
        {note}
      </div>
      <Toggle checked={checked} onChange={onChange} ariaLabel={label} disabled={saving || !!locked || !canWrite} />
    </div>
  )
}

// A single-select site-control (string/enum value), saved on change. Mirrors ToggleControl but for an
// enum setting (e.g. the messaging provider twilio|aws).
export function SelectControl({
  settingKey,
  label,
  hint,
  initial,
  options,
  stacked,
  refreshOnSave,
}: {
  settingKey: string
  label: string
  hint?: string
  initial: string
  options: { value: string; label: string }[]
  /** The label on the line above, as a text field beside it has it. */
  stacked?: boolean
  refreshOnSave?: boolean
}) {
  const router = useRouter()
  const { showToast } = useToast()
  const canWrite = useCanWrite('settings:write')
  const t = useTranslations('admin.core')
  const tc = useTranslations('common')
  const [value, setValue] = useState(initial)
  const [saving, setSaving] = useState(false)

  async function onChange(next: string) {
    const prev = value
    setValue(next)
    setSaving(true)
    const ok = await patchSetting(settingKey, next)
    setSaving(false)
    if (!ok) {
      setValue(prev)
      showToast(t('siteControls.toast.saveFailed'), 'error')
    } else {
      showToast(tc('status.saved'), 'success')
      if (refreshOnSave) router.refresh()
    }
  }

  if (stacked)
    return (
      <div data-anchor="field">
        <div className="flex items-baseline gap-2 max-md:flex-wrap max-md:gap-y-0 [@media(hover:none)]:flex-wrap [@media(hover:none)]:gap-y-0 mb-1 min-w-0">
          <span className="text-sm font-medium text-foreground shrink-0">{label}</span>
          {hint && <span title={hint} className="text-xs text-foreground-muted truncate max-md:whitespace-normal [@media(hover:none)]:whitespace-normal">{hint}</span>}
        </div>
        <AdminSelect className="w-full" value={value} options={options} onChange={onChange} ariaLabel={label} disabled={saving || !canWrite} sm />
      </div>
    )

  return (
    <div
      data-anchor="field"
      data-list-card=""
      className={`flex items-center justify-between gap-3 p-4 bg-surface-secondary rounded-lg border border-border-default ${!canWrite ? 'opacity-60' : ''}`}
    >
      <div className="min-w-0">
        <p className="text-sm font-semibold text-foreground">{label}</p>
        {hint && <p className="text-xs text-foreground-muted mt-0.5">{hint}</p>}
      </div>
      <AdminSelect className="shrink-0" value={value} options={options} onChange={onChange} ariaLabel={label} disabled={saving || !canWrite} sm />
    </div>
  )
}

// Keys Chrome/browsers reserve with a plain Ctrl/⌘ modifier — these keep their
// default browser behavior and cannot be used for our shortcuts. Add Shift to the
// combo (⌘/Ctrl + Shift + key) to use any of these instead.
const RESERVED_MOD_KEYS = new Set([
  'r',
  'f',
  'l',
  't',
  'w',
  'n',
  'a',
  'c',
  'v',
  'x',
  'z',
  'y',
  'p',
  's',
  'd',
  'h',
  'j',
  'u',
  'q',
])

function comboLabel(raw: string, isMac: boolean): string {
  const v = raw.toLowerCase().trim()
  const mod = isMac ? '⌘' : 'Ctrl'
  if (/^f([1-9]|1[0-2])$/.test(v)) return v.toUpperCase()
  if (v.startsWith('mod+shift+')) return `${mod}+⇧+${v.slice(10).toUpperCase()}`
  if (v.startsWith('mod+')) return `${mod}+${v.slice(4).toUpperCase()}`
  return v.toUpperCase()
}

function findShortcutConflict(combo: string, ownKey: string): string | null {
  if (typeof window === 'undefined') return null
  const w = window as any
  const registry = w.__jeffiShortcutRegistry as Map<string, string> | undefined
  if (registry) {
    for (const [k, v] of registry) {
      if (k === ownKey) continue
      if (v === combo) return k
    }
  }
  const customList = w.__jeffiCustomShortcutList as string[] | undefined
  if (Array.isArray(customList) && customList.includes(combo)) return 'custom'
  return null
}

function registerShortcut(ownKey: string, combo: string) {
  if (typeof window === 'undefined') return
  const w = window as any
  if (!w.__jeffiShortcutRegistry) w.__jeffiShortcutRegistry = new Map<string, string>()
  w.__jeffiShortcutRegistry.set(ownKey, combo)
}

export function KeyboardShortcutControl({
  settingKey,
  label,
  initial,
}: {
  settingKey: string
  label: string
  initial: string
}) {
  const { showToast } = useToast()
  const canWrite = useCanWrite('settings:write')
  const t = useTranslations('admin.core')
  const tc = useTranslations('common')
  const [isMac, setIsMac] = useState(false)
  const id = useId()
  const [saving, setSaving] = useState(false)

  function parse(raw: string): { modifier: string; key: string } {
    const v = raw.toLowerCase().trim()
    if (/^f([1-9]|1[0-2])$/.test(v)) return { modifier: 'f', key: v }
    if (v.startsWith('mod+shift+')) return { modifier: 'mod+shift', key: v.slice(10) }
    if (v.startsWith('mod+')) return { modifier: 'mod', key: v.slice(4) }
    if (v.length === 1) return { modifier: 'mod', key: v }
    return { modifier: 'mod', key: '' }
  }

  const parsed = parse(initial)
  const [modifier, setModifier] = useState(parsed.modifier)
  const [key, setKey] = useState(parsed.key)
  const [inputDisplay, setInputDisplay] = useState(parsed.key.toUpperCase())

  useEffect(() => {
    setIsMac(/mac/i.test(navigator.platform) || /mac/i.test(navigator.userAgent))
    registerShortcut(settingKey, initial.toLowerCase().trim())
  }, [settingKey, initial])

  async function save(mod: string, k: string) {
    if (!k) return
    const stored = mod === 'f' ? k : `${mod}+${k}`
    const conflict = findShortcutConflict(stored, settingKey)
    if (conflict) {
      showToast(t('siteControls.keys.taken', { combo: comboLabel(stored, isMac) }), 'error')
      return
    }
    registerShortcut(settingKey, stored)
    setSaving(true)
    const ok = await patchSetting(settingKey, stored)
    setSaving(false)
    showToast(ok ? tc('status.saved') : t('siteControls.toast.saveFailed'), ok ? 'success' : 'error')
  }

  function handleModifierChange(mod: string) {
    if (mod === 'f') {
      const fkey = /^f([1-9]|1[0-2])$/.test(key) ? key : 'f1'
      const conflict = findShortcutConflict(fkey, settingKey)
      if (conflict) {
        showToast(t('siteControls.keys.taken', { combo: fkey.toUpperCase() }), 'error')
        return
      }
      setModifier(mod)
      setKey(fkey)
      save(mod, fkey)
    } else {
      if (!key) {
        setModifier(mod)
        return
      }
      const stored = `${mod}+${key}`
      const conflict = findShortcutConflict(stored, settingKey)
      if (conflict) {
        showToast(t('siteControls.keys.taken', { combo: comboLabel(stored, isMac) }), 'error')
        return
      }
      setModifier(mod)
      save(mod, key)
    }
  }

  function applyKey(k: string, mod: string) {
    if (mod !== 'mod+shift' && RESERVED_MOD_KEYS.has(k)) {
      showToast(t('siteControls.keys.reserved', { combo: `${isMac ? '⌘' : 'Ctrl'}+${k.toUpperCase()}` }), 'error')
      return
    }
    const stored = mod === 'f' ? k : `${mod}+${k}`
    const conflict = findShortcutConflict(stored, settingKey)
    if (conflict) {
      showToast(t('siteControls.keys.taken', { combo: comboLabel(stored, isMac) }), 'error')
      return
    }
    setKey(k)
    setInputDisplay(k.toUpperCase())
    save(mod, k)
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Tab') return
    e.preventDefault()
    e.stopPropagation()
    const k = e.key.toLowerCase()
    if (/^[a-z0-9]$/.test(k)) applyKey(k, modifier)
  }

  const modName = isMac ? '⌘' : 'Ctrl'

  const comboPreview =
    modifier === 'f'
      ? key.toUpperCase()
      : modifier === 'mod+shift'
        ? `${modName}+⇧+${key.toUpperCase()}`
        : `${modName}+${key.toUpperCase()}`

  const modifierOptions = [
    { value: 'mod', label: t('siteControls.keys.modKey', { mod: modName }) },
    { value: 'mod+shift', label: t('siteControls.keys.modShiftKey', { mod: modName }) },
    { value: 'f', label: t('siteControls.keys.fOnly') },
  ]

  const fkeyOptions = Array.from({ length: 12 }, (_, i) => ({
    value: `f${i + 1}`,
    label: `F${i + 1}`,
  }))

  return (
    <div data-anchor="field" role="group" aria-labelledby={`${id}-label`} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 py-2 px-3 rounded-lg border border-border-default bg-surface-secondary sm:flex">
      <span id={`${id}-label`} title={label} className="min-w-0 sm:w-24 sm:shrink-0 text-sm font-medium text-foreground truncate">{label}</span>
      <kbd className="w-20 h-control-sm shrink-0 inline-flex items-center justify-center px-2 rounded-lg border border-border-secondary bg-surface text-xs font-mono text-foreground-secondary select-none">
        {comboPreview || '—'}
      </kbd>
      <div className="min-w-0 sm:flex-1">
        <AdminSelect
          value={modifier}
          options={modifierOptions}
          onChange={handleModifierChange}
          disabled={saving || !canWrite}
          sm
        />
      </div>
      <div className="w-20 sm:w-16 shrink-0">
        {modifier === 'f' ? (
          <AdminSelect
            value={/^f([1-9]|1[0-2])$/.test(key) ? key : 'f1'}
            options={fkeyOptions}
            onChange={k => {
              const conflict = findShortcutConflict(k, settingKey)
              if (conflict) {
                showToast(t('siteControls.keys.taken', { combo: k.toUpperCase() }), 'error')
                return
              }
              setKey(k)
              save('f', k)
            }}
            disabled={saving || !canWrite}
            sm
          />
        ) : (
          <input
            type="text"
            value={inputDisplay}
            disabled={saving || !canWrite}
            readOnly
            onKeyDown={handleKeyDown}
            placeholder={t('siteControls.keys.placeholder')}
            title={t('siteControls.keys.record')}
            className="w-full text-center px-2 h-control-sm text-sm font-mono border border-border-secondary rounded-lg bg-surface text-foreground focus:outline-none focus:ring-2 focus:ring-accent-500 focus:border-accent-500 disabled:opacity-60 cursor-pointer caret-transparent"
          />
        )}
      </div>
    </div>
  )
}
