'use client'

import { useTranslations } from 'next-intl'
import { NDV_MIME, tokenFor, typeOf } from './data'

type Seg = string | number

function Leaf({ value }: { value: unknown }) {
  const t = typeOf(value)
  const cls = t === 'string' ? 'text-green-700 dark:text-green-400' : t === 'number' ? 'text-blue-700 dark:text-blue-400' : 'text-foreground-secondary'
  return <span className={`break-all font-mono text-[11px] ${cls}`}>{t === 'string' ? JSON.stringify(value) : String(value)}</span>
}

function Entry({ name, value, root, segments, depth, onPick }: { name: string; value: unknown; root: string; segments: Seg[]; depth: number; onPick?: (root: string, segments: Seg[]) => void }) {
  const t = useTranslations('controller.workflows')
  const text = tokenFor(root, segments, false)
  const container = value !== null && typeof value === 'object'
  const key = (
    <button
      type="button"
      draggable
      aria-label={t('ndv.insertPath', { path: text })}
      title={text}
      className="break-all text-start font-mono text-[11px] text-foreground hover:underline"
      onDragStart={e => {
        e.dataTransfer.setData(NDV_MIME, JSON.stringify({ root, segments }))
        e.dataTransfer.setData('text/plain', text)
        e.dataTransfer.effectAllowed = 'copy'
      }}
      onClick={() => onPick?.(root, segments)}
    >
      {name}
    </button>
  )
  if (!container) {
    return (
      <div className="flex flex-wrap gap-1.5 ps-3">
        {key}
        <Leaf value={value} />
      </div>
    )
  }
  const entries: [string, unknown][] = Array.isArray(value) ? value.map((v, i) => [String(i), v]) : Object.entries(value as Record<string, unknown>)
  return (
    <details open={depth < 1} className="ps-3">
      <summary className="cursor-pointer select-none">
        {key} <span className="text-[10px] text-foreground-muted">{Array.isArray(value) ? `[${entries.length}]` : `{${entries.length}}`}</span>
      </summary>
      {entries.map(([k, v]) => (
        <Entry key={k} name={k} value={v} root={root} segments={[...segments, Array.isArray(value) ? Number(k) : k]} depth={depth + 1} onPick={onPick} />
      ))}
    </details>
  )
}

/** A value as a collapsible tree; its names drag and click like the schema rows. */
export default function JsonView({ value, root, prefix = [], onPick }: { value: unknown; root: string; prefix?: Seg[]; onPick?: (root: string, segments: Seg[]) => void }) {
  const t = useTranslations('controller.workflows')
  if (value === undefined) return <p className="text-[11px] text-foreground-muted">{t('ndv.noData')}</p>
  if (value === null || typeof value !== 'object') return <Leaf value={value} />
  const entries: [string, unknown][] = Array.isArray(value) ? value.map((v, i) => [String(i), v]) : Object.entries(value as Record<string, unknown>)
  return (
    <div dir="ltr" data-testid="json-view" className="-ms-3">
      {entries.map(([k, v]) => (
        <Entry key={k} name={k} value={v} root={root} segments={[...prefix, Array.isArray(value) ? Number(k) : k]} depth={0} onPick={onPick} />
      ))}
    </div>
  )
}
