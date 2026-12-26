'use client'

import { useEffect, useMemo, useState, type RefObject } from 'react'
import { useTranslations } from 'next-intl'
import { Search } from 'lucide-react'
import Popover from '@/components/ui/Popover'

type Emoji = { emoji: string; name: string }
type Group = { name: string; slug: string; emojis: Emoji[] }

const RECENT_KEY = 'jeffi:emoji-recent'
const GROUP_ICON: Record<string, string> = {
  smileys_emotion: '😀', people_body: '👋', animals_nature: '🌿', food_drink: '🍔', travel_places: '✈️',
  activities: '⚽', objects: '💡', symbols: '✅', flags: '🏳️',
}

let cache: Promise<Group[]> | null = null
const loadGroups = () => (cache ??= import('unicode-emoji-json/data-by-group.json').then(m => (m.default ?? m) as Group[]))

function readRecent(): string[] {
  try { return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]') } catch { return [] }
}

// i18n-keys: admin.customers.templates.emoji.group.*
export default function EmojiPicker({ anchor, onPick, onClose }: { anchor: RefObject<HTMLElement | null>; onPick: (e: string) => void; onClose: () => void }) {
  const t = useTranslations('admin.customers')
  const [groups, setGroups] = useState<Group[] | null>(null)
  const [q, setQ] = useState('')
  const [tab, setTab] = useState('recent')
  const [recent, setRecent] = useState<string[]>([])

  useEffect(() => {
    loadGroups().then(setGroups)
    const r = readRecent()
    setRecent(r)
    if (!r.length) setTab('smileys_emotion')
  }, [])

  const shown = useMemo<Emoji[]>(() => {
    if (!groups) return []
    const needle = q.trim().toLowerCase()
    if (needle) return groups.flatMap(g => g.emojis).filter(e => e.name.includes(needle)).slice(0, 240)
    if (tab === 'recent') return recent.map(e => ({ emoji: e, name: '' }))
    return groups.find(g => g.slug === tab)?.emojis ?? []
  }, [groups, q, tab, recent])

  function pick(e: string) {
    const next = [e, ...recent.filter(x => x !== e)].slice(0, 32)
    setRecent(next)
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(next)) } catch {}
    onPick(e)
  }

  return (
    <Popover open anchor={anchor} placement="bottom-start" onDismiss={onClose} className="w-80 max-w-[calc(100vw-1rem)] bg-surface-elevated border border-border-default rounded-xl shadow-xl animate-fade-in">
      <div className="p-2 border-b border-border-default">
        <div className="relative">
          <Search className="w-4 h-4 absolute start-2.5 top-1/2 -translate-y-1/2 text-foreground-muted" />
          <input
            autoFocus
            value={q}
            onChange={e => setQ(e.target.value)}
            placeholder={t('templates.emoji.search')}
            className="w-full ps-8 pe-3 py-1.5 max-md:h-control text-sm border border-border-secondary rounded-lg bg-surface text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500 focus:border-transparent"
          />
        </div>
      </div>
      {!q && (
        <div className="flex px-1 border-b border-border-default overflow-x-auto">
          {[{ slug: 'recent', icon: '🕘' }, ...(groups ?? []).map(g => ({ slug: g.slug, icon: GROUP_ICON[g.slug] ?? g.emojis[0]?.emoji }))].map(item => (
            <button
              key={item.slug}
              type="button"
              title={t.has(`templates.emoji.group.${item.slug}`) ? t(`templates.emoji.group.${item.slug}`) : item.slug.replace(/_/g, ' ')}
              onClick={() => setTab(item.slug)}
              className={`px-2 py-1.5 max-md:min-h-control text-base border-b-2 -mb-px transition-colors ${tab === item.slug ? 'border-accent-500' : 'border-transparent opacity-60 hover:opacity-100'}`}
            >
              {item.icon}
            </button>
          ))}
        </div>
      )}
      <div className="h-56 overflow-y-auto p-2">
        {!groups && (
          <div className="grid grid-cols-8 gap-1">
            {Array.from({ length: 40 }).map((_, i) => <div key={i} className="h-8 rounded-md bg-surface-secondary animate-pulse" />)}
          </div>
        )}
        {groups && shown.length === 0 && (
          <p className="py-10 text-center text-xs text-foreground-muted">{q ? t('templates.emoji.none') : t('templates.emoji.recentEmpty')}</p>
        )}
        {groups && shown.length > 0 && (
          <div className="grid grid-cols-8 gap-1">
            {shown.map(e => (
              <button key={e.emoji} type="button" title={e.name} onClick={() => pick(e.emoji)} className="h-control text-xl rounded-md hover:bg-surface-secondary transition-colors">
                {e.emoji}
              </button>
            ))}
          </div>
        )}
      </div>
    </Popover>
  )
}
