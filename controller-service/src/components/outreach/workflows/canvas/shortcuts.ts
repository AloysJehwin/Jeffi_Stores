export type ShortcutAction = 'undo' | 'redo' | 'duplicate' | 'disable' | 'fit' | 'selectAll' | 'tidy' | 'search' | 'delete' | 'group' | 'ungroup'

export interface KeyLike {
  key: string
  ctrlKey?: boolean
  metaKey?: boolean
  shiftKey?: boolean
  altKey?: boolean
}

/** Copy and paste are the browser's own `copy` and `paste` events (they carry the clipboard, also across tabs), so they are not matched here. */
export const SHORTCUT_HELP: { id: string; keys: string; label: string }[] = [
  { id: 'delete', keys: 'Delete', label: 'Delete the selection' },
  { id: 'duplicate', keys: 'Ctrl/Cmd+D', label: 'Duplicate' },
  { id: 'disable', keys: 'D', label: 'Turn the selected nodes off or on' },
  { id: 'fit', keys: '1', label: 'Fit the workflow in view' },
  { id: 'undo', keys: 'Ctrl/Cmd+Z', label: 'Undo' },
  { id: 'redo', keys: 'Ctrl/Cmd+Shift+Z', label: 'Redo' },
  { id: 'copyPaste', keys: 'Ctrl/Cmd+C / V', label: 'Copy and paste nodes' },
  { id: 'search', keys: '/', label: 'Add a node by search' },
  { id: 'tidy', keys: 'Shift+Alt+T', label: 'Tidy up' },
  { id: 'group', keys: 'Ctrl/Cmd+G', label: 'Put the selection in a builder' },
  { id: 'ungroup', keys: 'Ctrl/Cmd+Shift+G', label: 'Ungroup the builder' },
]

/** What a key press asks for, or null. Text fields are the caller's check (isTextTarget). */
export function matchShortcut(e: KeyLike): ShortcutAction | null {
  const mod = !!(e.ctrlKey || e.metaKey)
  const k = e.key.toLowerCase()
  if (mod) {
    if (e.altKey) return null
    if (k === 'z') return e.shiftKey ? 'redo' : 'undo'
    if (k === 'y') return 'redo'
    if (k === 'd') return 'duplicate'
    if (k === 'a') return 'selectAll'
    if (k === 'g') return e.shiftKey ? 'ungroup' : 'group'
    return null
  }
  if (e.altKey && e.shiftKey && k === 't') return 'tidy'
  if (e.altKey || e.shiftKey) return null
  if (k === 'd') return 'disable'
  if (k === '1') return 'fit'
  if (k === '/') return 'search'
  if (k === 'delete') return 'delete'
  return null
}

/** Focus is somewhere text is typed: shortcuts and the browser's own undo and copy keep to the field. */
export function isTextTarget(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null
  if (!el || typeof el.tagName !== 'string') return false
  const tag = el.tagName
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true
  if (tag === 'INPUT') {
    const type = (el as HTMLInputElement).type
    return !['checkbox', 'radio', 'button', 'submit', 'range'].includes(type)
  }
  return el.isContentEditable === true
}
