'use client'

import { useCallback, useEffect, useState } from 'react'
import { Check, CircleAlert } from 'lucide-react'
import { api, btnGhost } from '@/components/admin/kit/core'
import { Panel, StatusLine } from './parts'

// Flagship, platform scope: the photo libraries every store's stock search uses. Their keys are platform secrets, so
// nothing is typed here: the card says which are set and tests them.

export const STOCK_URL = '/api/admin/settings/providers/stock'

type Name = 'pexels' | 'pixabay'
type Result = { ok: boolean; message: string }

const LIBS: { id: Name; label: string; env: string; getKey: string }[] = [
  { id: 'pexels', label: 'Pexels', env: 'PEXELS_API_KEY', getKey: 'https://www.pexels.com/api/' },
  { id: 'pixabay', label: 'Pixabay', env: 'PIXABAY_API_KEY', getKey: 'https://pixabay.com/api/docs/' },
]

function Outcome({ r }: { r: Result | null }) {
  if (!r) return null
  return (
    <p role="status" className={`flex items-start gap-1 text-xs ${r.ok ? 'text-green-700 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
      {r.ok ? <Check className="mt-px h-3.5 w-3.5 shrink-0" /> : <CircleAlert className="mt-px h-3.5 w-3.5 shrink-0" />}
      {r.message}
    </p>
  )
}

function Library({ lib, set, canWrite }: { lib: (typeof LIBS)[number]; set: boolean; canWrite: boolean }) {
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<Result | null>(null)

  const test = async () => {
    setBusy(true)
    setResult(null)
    const { ok, data } = await api(STOCK_URL, { method: 'POST', json: { action: 'test', provider: lib.id } })
    setBusy(false)
    setResult({ ok: ok && data.ok !== false, message: data.message || data.error || (ok ? 'Done.' : 'Something went wrong.') })
  }

  return (
    <li className="space-y-2 px-3 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-medium text-foreground">{lib.label}</span>
        <StatusLine ok={set}>{set ? 'Key set' : 'No key: stock search skips it'}</StatusLine>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <code className="text-xs text-foreground-muted">{lib.env}</code>
        {set && canWrite && (
          <button type="button" className={btnGhost} disabled={busy} onClick={test}>
            {busy ? 'Testing…' : 'Test'}
          </button>
        )}
      </div>
      {!set && (
        <p className="text-xs text-foreground-muted">
          Add it to the platform&apos;s secrets, then rebuild the AI gateway&apos;s secret and restart it. Get a key at{' '}
          <a className="underline" href={lib.getKey} target="_blank" rel="noreferrer">
            {lib.getKey.replace(/^https:\/\/(www\.)?/, '').replace(/\/$/, '')}
          </a>
          .
        </p>
      )}
      <Outcome r={result} />
    </li>
  )
}

export default function StockImagesCard({ canWrite }: { canWrite: boolean }) {
  const [keys, setKeys] = useState<Record<Name, boolean> | null>(null)
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(async () => {
    const { ok, data } = await api<{ keys: Record<Name, boolean> }>(STOCK_URL)
    if (ok) setKeys(data.keys)
    else setError(data.error || 'Could not load the stock image keys')
  }, [])
  useEffect(() => {
    load()
  }, [load])

  return (
    <Panel id="providers-stock" title="Stock images" description="The photo libraries searched before AI generation, for every store. The AI gateway holds their keys, from the platform's secrets.">
      {error ? (
        <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
      ) : !keys ? (
        <p role="status" className="text-sm text-foreground-muted">
          Loading…
        </p>
      ) : (
        <ul aria-label="Stock photo libraries" className="divide-y divide-border-default rounded-lg border border-border-default">
          {LIBS.map(lib => (
            <Library key={lib.id} lib={lib} set={keys[lib.id]} canWrite={canWrite} />
          ))}
        </ul>
      )}
    </Panel>
  )
}
