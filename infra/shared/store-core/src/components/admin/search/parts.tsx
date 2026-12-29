import type { ReactNode } from 'react'

/** "mod+shift+p" → ⌘⇧P on a Mac, Ctrl+Shift+P elsewhere. */
export function formatCombo(combo: string, mac: boolean): string[] {
  return combo
    .toLowerCase()
    .split('+')
    .filter(Boolean)
    .map(k => {
      if (k === 'mod') return mac ? '⌘' : 'Ctrl'
      if (k === 'shift') return mac ? '⇧' : 'Shift'
      if (k === 'alt') return mac ? '⌥' : 'Alt'
      return k.toUpperCase()
    })
}

export function isEditable(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null
  if (!el) return false
  return el.isContentEditable || el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT'
}

export function Keys({ keys, className = '', dark }: { keys: string[]; className?: string; dark?: boolean }) {
  return (
    <span className={`inline-flex items-center gap-0.5 ${className}`}>
      {keys.map((k, i) => (
        <kbd
          key={i}
          className={`inline-flex h-5 min-w-[1.25rem] items-center justify-center rounded px-1 font-sans text-[11px] font-medium leading-none ${
            dark ? 'bg-white/10 text-white/70' : 'border border-border-default bg-surface text-foreground-muted'
          }`}
        >
          {k}
        </kbd>
      ))}
    </span>
  )
}

export function Highlight({ text, indices }: { text: string; indices: number[] }) {
  if (!indices.length) return <>{text}</>
  const set = new Set(indices)
  const parts: ReactNode[] = []
  let buf = ''
  let on = false
  const flush = (i: number) => {
    if (!buf) return
    parts.push(on ? <mark key={i} className="bg-transparent font-semibold text-foreground underline decoration-accent-500 decoration-2 underline-offset-2">{buf}</mark> : buf)
    buf = ''
  }
  for (let i = 0; i < text.length; i++) {
    const hit = set.has(i)
    if (hit !== on) {
      flush(i)
      on = hit
    }
    buf += text[i]
  }
  flush(text.length)
  return <>{parts}</>
}
