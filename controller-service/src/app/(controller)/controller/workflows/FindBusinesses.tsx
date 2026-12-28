'use client'

import Link from 'next/link'
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useTranslations } from 'next-intl'
import { ExternalLink, Search } from 'lucide-react'
import { api, Badge, btnPrimary } from '@/components/admin/kit/core'
import { FormField, FormGrid, NumberInput, TextInput } from '@/components/admin/kit/form'
import AdminSelect from '@/components/admin/AdminSelect'
import Popover from '@/components/ui/Popover'
import { useActionToast } from '@/components/admin/kit/toast'
import type { ImportSummary } from '@controller/lib/outreach/import'
import type { OutreachList } from '@controller/lib/outreach/types'
import {
  PLACES_API, estimatePlacesCost, placesSuggestions, type PlaceVerdict, type PlacesSearchResult, type PlacesSettings,
} from '@controller/lib/outreach/places/model'
import { BASE, maskPhone } from './shared'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import Toggle from '@/components/ui/Toggle'

// Outreach › Lists › Find businesses: a billed Google Places search, a preview to tick from, then the ticked new
// businesses become contacts of a new or existing Find businesses list.

const RECENT_KEY = 'jeffi.outreach.places.recent'
const RECENT_MAX = 6
type Recent = { query: string; area: string }
type Option = { kind: 'recent'; r: Recent } | { kind: 'suggestion'; query: string }

function readRecent(): Recent[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]')
    return Array.isArray(v) ? v.filter(x => x && typeof x.query === 'string' && typeof x.area === 'string').slice(0, RECENT_MAX) : []
  } catch {
    return []
  }
}

const VERDICT_TONE: Record<PlaceVerdict, 'green' | 'amber' | 'red' | 'muted'> = {
  new: 'green', exists: 'muted', suppressed: 'red', no_mobile: 'muted', has_website: 'muted', closed: 'muted', repeat: 'amber',
}

export default function FindBusinesses({
  agentId,
  mode,
  name,
  lists,
  canWrite: canWriteProp,
  onAdded,
}: {
  agentId: string
  mode: 'contacts' | 'jobs' | null
  name: string
  lists: (OutreachList & { skill_title?: string | null })[] | null
  canWrite: boolean
  onAdded: (listName: string, summary: ImportSummary) => void
}) {
  const t = useTranslations('controller.console')
  const toast = useActionToast()
  const canWrite = useCanWrite('ecom_outreach:write') && canWriteProp
  const [settings, setSettings] = useState<PlacesSettings | null>(null)
  const [query, setQuery] = useState('')
  const [area, setArea] = useState('')
  const [max, setMax] = useState('20')
  const [busy, setBusy] = useState<'search' | 'add' | null>(null)
  const [result, setResult] = useState<PlacesSearchResult | null>(null)
  const [ticked, setTicked] = useState<Set<string>>(new Set())
  const [target, setTarget] = useState('')
  const [recent, setRecent] = useState<Recent[]>([])
  const [open, setOpen] = useState(false)
  const [hi, setHi] = useState(0)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    api<PlacesSettings>(PLACES_API).then(({ ok, data }) => ok && setSettings(data))
    setRecent(readRecent())
  }, [])

  // Predictions first while typing; recent searches on an empty field.
  const options: Option[] = useMemo(() => {
    const typed = query.trim().toLowerCase()
    const mine = recent.filter(r => !typed || r.query.toLowerCase().includes(typed)).map(r => ({ kind: 'recent' as const, r }))
    const guesses = placesSuggestions(query).map(q => ({ kind: 'suggestion' as const, query: q }))
    return typed ? [...guesses, ...mine] : [...mine, ...guesses]
  }, [query, recent])

  const pick = (o: Option | undefined) => {
    if (!o) return
    if (o.kind === 'recent') {
      setQuery(o.r.query)
      setArea(o.r.area)
    } else setQuery(o.query)
    setOpen(false)
  }
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      setOpen(true)
      setHi(h => (options.length ? (h + (e.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length : 0))
    } else if (e.key === 'Enter' && open && options[hi]) {
      e.preventDefault()
      pick(options[hi])
    } else if (e.key === 'Escape') setOpen(false)
  }

  const maxResults = Math.min(Math.max(Number(max) || 0, 0), settings?.maxResults ?? 60)
  const estimate = settings && maxResults ? estimatePlacesCost(maxResults, settings.usdInr) : null
  const placesLists = (lists ?? []).filter(l => l.source === 'google_places')
  const blocked = !settings ? null : !settings.enabled ? t('outreach.places.off') : !settings.configured ? t('outreach.places.noKey', { env: settings.env }) : mode === 'jobs' ? t('outreach.places.jobsAgent') : null
  const canSearch = canWrite && !!settings && !blocked && query.trim().length >= 2 && area.trim().length >= 2 && maxResults >= 1 && busy === null
  const addable = result?.rows.filter(r => r.verdict === 'new') ?? []

  async function search() {
    setBusy('search')
    const { ok, data } = await api<PlacesSearchResult>(PLACES_API, { method: 'POST', json: { query: query.trim(), area: area.trim(), maxResults } })
    setBusy(null)
    if (!ok) return toast.error(data.error || t('outreach.places.searchFailed'))
    setResult(data)
    setTicked(new Set())
    const next = [{ query: query.trim(), area: area.trim() }, ...recent.filter(r => r.query !== query.trim() || r.area !== area.trim())].slice(0, RECENT_MAX)
    setRecent(next)
    try {
      localStorage.setItem(RECENT_KEY, JSON.stringify(next))
    } catch {
      // private mode: recent searches are a convenience
    }
  }

  async function add() {
    if (!result) return
    const listName = target ? placesLists.find(l => l.id === target)?.name ?? '' : name.trim()
    setBusy('add')
    const json = { searchId: result.searchId, placeIds: [...ticked], ...(target ? { listId: target } : { name: listName, agentId: agentId === 'default' ? null : agentId }) }
    const { ok, data } = await api<{ list: OutreachList; summary: ImportSummary }>(`${PLACES_API}/add`, { method: 'POST', json })
    setBusy(null)
    if (!ok) return toast.error(data.error || t('outreach.places.addFailed'))
    toast.success(t('outreach.places.added', { count: String(data.summary.inserted) }))
    setResult(null)
    setTicked(new Set())
    onAdded(listName, data.summary)
  }

  const toggle = (id: string, on: boolean) => setTicked(cur => {
    const next = new Set(cur)
    if (on) next.add(id)
    else next.delete(id)
    return next
  })
  const allTicked = addable.length > 0 && addable.every(r => ticked.has(r.placeId))

  return (
    <div className="space-y-4">
      <p className="text-sm text-foreground-muted">{t('outreach.places.intro')}</p>
      <p className="text-sm text-foreground-muted">
        {t.rich('outreach.shops.link', { link: c => <Link href={`${BASE}/shops`} className="font-medium text-accent-600 hover:underline dark:text-accent-400">{c}</Link> })}
      </p>
      {blocked && <p role="alert" className="break-words text-sm text-amber-700 dark:text-amber-400">{blocked}</p>}
      <FormGrid cols={3}>
        <FormField label={t('outreach.places.what')} htmlFor="places-query">
          <div ref={box} className="relative">
            <Search aria-hidden className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground-muted" />
            <TextInput
              id="places-query"
              role="combobox"
              aria-expanded={open && options.length > 0}
              aria-controls="places-query-list"
              aria-autocomplete="list"
              autoComplete="off"
              className="ps-9"
              maxLength={80}
              value={query}
              disabled={!canWrite}
              placeholder={t('outreach.places.whatPlaceholder')}
              onFocus={() => {
                setHi(0)
                setOpen(true)
              }}
              onBlur={() => setTimeout(() => setOpen(false), 120)}
              onKeyDown={onKey}
              onChange={e => {
                setQuery(e.target.value)
                setHi(0)
                setOpen(true)
              }}
            />
            <Popover as="ul" open={open && options.length > 0} anchor={box} placement="bottom-start" sameWidth id="places-query-list" role="listbox" aria-label={t('outreach.places.suggestions')} className="max-h-[280px] min-w-[16rem] overflow-y-auto rounded-lg border border-border-default bg-surface-elevated py-1 shadow-xl">
              {options.map((o, i) => (
                <li key={o.kind === 'recent' ? `r-${o.r.query}-${o.r.area}` : `s-${o.query}`} role="option" aria-selected={i === hi}>
                  <button
                    type="button"
                    tabIndex={-1}
                    onMouseDown={e => e.preventDefault()}
                    onClick={() => pick(o)}
                    onMouseEnter={() => setHi(i)}
                    className={`w-full px-3 py-2 max-md:min-h-control text-start text-sm ${i === hi ? 'bg-accent-50 text-accent-700 dark:bg-accent-900/20 dark:text-accent-300' : 'text-foreground-secondary'}`}
                  >
                    {o.kind === 'recent' ? (
                      <span className="flex items-baseline justify-between gap-3">
                        <span className="truncate">{t('outreach.places.recentItem', { query: o.r.query, area: o.r.area })}</span>
                        <span className="shrink-0 text-xs text-foreground-muted">{t('outreach.places.recent')}</span>
                      </span>
                    ) : (
                      <span className="truncate">{o.query}</span>
                    )}
                  </button>
                </li>
              ))}
            </Popover>
          </div>
        </FormField>
        <FormField label={t('outreach.places.area')} htmlFor="places-area">
          <TextInput id="places-area" maxLength={80} value={area} disabled={!canWrite} placeholder={t('outreach.places.areaPlaceholder')} onChange={e => setArea(e.target.value)} />
        </FormField>
        <FormField label={t('outreach.places.max')} htmlFor="places-max" hint={t('outreach.places.maxHint', { max: String(settings?.maxResults ?? 60) })}>
          <NumberInput id="places-max" min={1} max={settings?.maxResults ?? 60} step={1} value={max} disabled={!canWrite} onChange={e => setMax(e.target.value)} />
        </FormField>
      </FormGrid>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1 basis-64 text-xs text-foreground-muted">
          {estimate && <p className="text-sm text-foreground">{t('outreach.places.estimate', { requests: String(estimate.requests), usd: estimate.usd.toFixed(3), inr: estimate.inr.toFixed(2) })}</p>}
          {settings && <p>{t('outreach.places.estimateNote', { price: String(settings.pricePer1000Usd) })}</p>}
        </div>
        <button type="button" className={btnPrimary} disabled={!canSearch} onClick={search}>
          {busy === 'search' ? t('outreach.places.searching') : t('outreach.places.search')}
        </button>
      </div>

      {result && (
        <div role="status" className="space-y-3">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Badge tone="green">{t('outreach.places.canAdd', { count: String(addable.length) })}</Badge>
            <Badge tone="muted">{t('outreach.places.skipped', { count: String(result.rows.length - addable.length) })}</Badge>
            <span className="text-xs text-foreground-muted">{t('outreach.places.spent', { count: String(result.rows.length), requests: String(result.cost.requests), usd: result.cost.usd.toFixed(3), inr: result.cost.inr.toFixed(2) })}</span>
          </div>
          {!!result.rows.length && (
            <div className="overflow-x-auto max-h-96 rounded-lg border border-border-default">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-start text-foreground-muted border-b border-border-default [&>th]:font-medium">
                    <th className="px-3 py-1.5 w-8">
                      <div className="flex items-center"><Toggle size="sm" ariaLabel={t('outreach.places.tickAll')} checked={allTicked} disabled={!addable.length || !canWrite} onChange={on => setTicked(on ? new Set(addable.map(r => r.placeId)) : new Set())} /></div>
                    </th>
                    <th className="px-3 py-1.5">{t('outreach.places.business')}</th>
                    <th className="px-3 py-1.5">{t('outreach.lists.phone')}</th>
                    <th className="px-3 py-1.5 text-end">{t('outreach.places.ratings')}</th>
                    <th className="px-3 py-1.5">{t('outreach.lists.check')}</th>
                  </tr>
                </thead>
                <tbody>
                  {result.rows.map(r => (
                    <tr key={r.placeId} className="border-t border-border-default/60 align-top">
                      <td className="px-3 py-1.5">
                        {r.verdict === 'new' && <div className="flex items-center"><Toggle size="sm" ariaLabel={t('outreach.places.tick', { name: r.name })} checked={ticked.has(r.placeId)} disabled={!canWrite} onChange={on => toggle(r.placeId, on)} /></div>}
                      </td>
                      <td className="px-3 py-1.5 min-w-0">
                        <div className="flex items-center gap-1.5 font-medium text-foreground">
                          <span className="break-words">{r.name}</span>
                          {r.mapsUrl && (
                            <a href={r.mapsUrl} target="_blank" rel="noopener noreferrer" aria-label={t('outreach.places.maps', { name: r.name })} className="shrink-0 text-foreground-muted hover:text-foreground">
                              <ExternalLink aria-hidden className="h-3.5 w-3.5" />
                            </a>
                          )}
                        </div>
                        {r.address && <div className="break-words text-foreground-muted">{r.address}</div>}
                      </td>
                      <td className="px-3 py-1.5 tabular-nums">{maskPhone(r.mobile ?? r.phone)}</td>
                      <td className="px-3 py-1.5 text-end tabular-nums">{r.ratingCount ?? '-'}</td>
                      <td className="px-3 py-1.5">
                        {/* i18n-keys: controller.console.outreach.places.verdicts.* */}
                        <Badge tone={VERDICT_TONE[r.verdict]}>{t(`outreach.places.verdicts.${r.verdict}`)}</Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="flex flex-wrap items-end justify-end gap-3">
            <div className="w-full sm:w-72">
              <FormField label={t('outreach.places.addTo')}>
                <AdminSelect
                  ariaLabel={t('outreach.places.addTo')}
                  className="w-full"
                  value={target}
                  disabled={!canWrite}
                  onChange={setTarget}
                  options={[{ value: '', label: name.trim() ? t('outreach.places.newListNamed', { name: name.trim() }) : t('outreach.places.newList') }, ...placesLists.map(l => ({ value: l.id, label: l.name }))]}
                />
              </FormField>
            </div>
            <button type="button" className={btnPrimary} disabled={!canWrite || busy !== null || !ticked.size || (!target && (!name.trim() || mode === 'jobs'))} onClick={add}>
              {busy === 'add' ? t('outreach.places.adding') : t('outreach.places.add', { count: String(ticked.size) })}
            </button>
          </div>
          {!target && !name.trim() && <p className="text-xs text-foreground-muted">{t('outreach.places.nameFirst')}</p>}
        </div>
      )}
      {settings && <p className="text-xs text-foreground-muted">{t('outreach.places.policy', { days: String(settings.cacheDays) })}</p>}
    </div>
  )
}
