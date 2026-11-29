'use client'

import { useCallback, useEffect, useState } from 'react'
import { Check, CircleAlert, Loader2 } from 'lucide-react'
import { api, btnGhost, btnPrimary, inputCls } from '@/components/admin/kit/core'
import { Panel, StatusLine } from './parts'

// Flagship, platform scope: the Pexels and Pixabay keys every store's stock photo search uses. A service integration,
// so the key is entered here and stored encrypted; it is never shown again, and never lives in env or a secret store.

export const STOCK_URL = '/api/admin/settings/providers/stock'

type Name = 'pexels' | 'pixabay'
type Result = { ok: boolean; message: string }

const LIBS: { id: Name; label: string; getKey: string }[] = [
  { id: 'pexels', label: 'Pexels', getKey: 'https://www.pexels.com/api/' },
  { id: 'pixabay', label: 'Pixabay', getKey: 'https://pixabay.com/api/docs/' },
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

function Library({ lib, set, canWrite, onChange }: { lib: (typeof LIBS)[number]; set: boolean; canWrite: boolean; onChange: (keys: Record<Name, boolean>) => void }) {
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState<'save' | 'test' | 'remove' | null>(null)
  const [result, setResult] = useState<Result | null>(null)

  const post = async (action: 'save' | 'test' | 'remove') => {
    setBusy(action)
    setResult(null)
    const { ok, data } = await api(STOCK_URL, { method: 'POST', json: { action, provider: lib.id, ...(action === 'save' ? { key: key.trim() } : {}) } })
    setBusy(null)
    if (data.keys) onChange(data.keys)
    if (action === 'save' && ok) setKey('')
    setResult(action === 'remove' && ok ? { ok: true, message: `${lib.label} key removed.` } : { ok: ok && data.ok !== false, message: data.message || data.error || (ok ? 'Done.' : 'Something went wrong.') })
  }

  return (
    <li className="space-y-2 px-3 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-medium text-foreground">{lib.label}</span>
        <StatusLine ok={set}>{set ? 'Key set' : 'No key: stock search skips it'}</StatusLine>
      </div>
      {canWrite && (
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="password"
            className={`${inputCls} min-w-0 flex-1 font-mono`}
            aria-label={`${lib.label} API key`}
            placeholder={set ? 'Paste a new key to replace it' : 'Paste the API key'}
            autoComplete="off"
            spellCheck={false}
            value={key}
            onChange={e => setKey(e.target.value)}
          />
          <button type="button" className={btnPrimary} disabled={!key.trim() || !!busy} onClick={() => post('save')}>
            {busy === 'save' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {busy === 'save' ? 'Checking…' : set ? 'Replace' : 'Save'}
          </button>
          {set && (
            <>
              <button type="button" className={btnGhost} disabled={!!busy} onClick={() => post('test')}>
                {busy === 'test' ? 'Testing…' : 'Test'}
              </button>
              <button type="button" className={btnGhost} disabled={!!busy} onClick={() => post('remove')}>
                Remove
              </button>
            </>
          )}
        </div>
      )}
      {!set && (
        <p className="text-xs text-foreground-muted">
          Get a key at{' '}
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
    <Panel
      id="providers-stock"
      title="Stock images"
      description={`The photo libraries searched before AI generation, for every store. Keys are entered ${canWrite ? 'here' : 'in the controller'} and stored encrypted: never in env or a secret store, and never shown again.`}
    >
      {error ? (
        <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
      ) : !keys ? (
        <p role="status" className="text-sm text-foreground-muted">
          Loading…
        </p>
      ) : (
        <ul aria-label="Stock photo libraries" className="divide-y divide-border-default rounded-lg border border-border-default">
          {LIBS.map(lib => (
            <Library key={lib.id} lib={lib} set={keys[lib.id]} canWrite={canWrite} onChange={setKeys} />
          ))}
        </ul>
      )}
    </Panel>
  )
}
