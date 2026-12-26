'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Check, ExternalLink } from 'lucide-react'
import { api } from '@/components/admin/kit/core'
import { FormButton } from '@/components/admin/kit/form'
import { COUNTS } from '@/lib/google-ads/limits'
import { parseYouTubeId, youtubeThumb, youtubeWatchUrl, type ChannelVideos } from '@/lib/google-ads/video'
import { Chip, inputCls } from './fields'

// YouTube videos for a Demand Gen video ad: the connected channel's uploads to tick, or any public/unlisted link pasted.

export function YouTubeVideoPicker({ endpoint, value, onChange }: { endpoint: string; value: string[]; onChange: (ids: string[]) => void }) {
  const t = useTranslations('admin.marketing')
  const [list, setList] = useState<ChannelVideos | null>(null)
  const [link, setLink] = useState('')
  const [bad, setBad] = useState(false)
  const max = COUNTS.videoAdVideos[1]
  const full = value.length >= max

  useEffect(() => {
    let live = true
    api<ChannelVideos>(endpoint).then(r => {
      if (live) setList(r.ok ? r.data : { connected: true, channel: null, videos: [], error: r.data.error ?? t('googleAds.video.loadFailed') })
    })
    return () => {
      live = false
    }
  }, [endpoint, t])

  const titleOf = (id: string) => list?.videos.find(v => v.id === id)?.title || id
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter(x => x !== id) : full ? value : [...value, id])
  const add = () => {
    const id = parseYouTubeId(link)
    if (!id) return setBad(true)
    setBad(false)
    setLink('')
    if (!value.includes(id) && !full) onChange([...value, id])
  }

  return (
    <div className="space-y-2">
      <span className="text-xs font-medium text-foreground-secondary">{t('googleAds.video.title', { count: value.length, max })}</span>
      {value.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {value.map(id => (
            <Chip key={id} label={titleOf(id)} onRemove={() => onChange(value.filter(x => x !== id))} />
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <input
          className={`${inputCls} min-w-0 flex-1`}
          value={link}
          aria-label={t('googleAds.video.paste')}
          placeholder={t('googleAds.video.pastePlaceholder')}
          onChange={e => {
            setLink(e.target.value)
            setBad(false)
          }}
          onKeyDown={e => {
            if (e.key === 'Enter') {
              e.preventDefault()
              add()
            }
          }}
        />
        <FormButton type="button" variant="secondary" onClick={add} disabled={!link.trim() || full}>
          {t('googleAds.video.add')}
        </FormButton>
      </div>
      {bad && <p className="text-xs text-red-500">{t('googleAds.video.badLink')}</p>}
      <p className="text-xs text-foreground-muted">{t('googleAds.video.publicNote')}</p>

      {!list && <p className="text-xs text-foreground-muted">{t('googleAds.video.loading')}</p>}
      {list && !list.connected && <p className="text-xs text-foreground-muted">{t('googleAds.video.notConnected')}</p>}
      {list?.error && <p className="text-xs text-amber-600">{t('googleAds.video.channelFailed', { error: list.error })}</p>}
      {list?.connected && !list.error && !list.videos.length && <p className="text-xs text-foreground-muted">{t('googleAds.video.noVideos')}</p>}
      {list && list.videos.length > 0 && (
        <>
          {list.channel && <p className="text-xs text-foreground-muted">{t('googleAds.video.fromChannel', { channel: list.channel })}</p>}
          <div className="grid max-h-80 grid-cols-2 gap-2 overflow-y-auto sm:grid-cols-4">
            {list.videos.map(v => {
              const on = value.includes(v.id)
              const priv = v.privacy === 'private'
              return (
                <button
                  key={v.id}
                  type="button"
                  aria-pressed={on}
                  title={v.title}
                  disabled={priv || (!on && full)}
                  onClick={() => toggle(v.id)}
                  className={`relative overflow-hidden rounded-lg border text-start disabled:opacity-40 ${on ? 'border-accent-500 ring-2 ring-accent-500/50' : 'border-border-default'}`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={v.thumbnail || youtubeThumb(v.id)} alt="" className="aspect-video w-full object-cover" loading="lazy" />
                  <span className="block truncate px-2 py-1 text-xs text-foreground">{v.title || v.id}</span>
                  {priv && <span className="absolute start-1 top-1 rounded bg-black/70 px-1 text-[10px] text-white">{t('googleAds.video.private')}</span>}
                  {on && <Check className="absolute end-1 top-1 h-4 w-4 rounded-full bg-accent-500 p-0.5 text-white" />}
                </button>
              )
            })}
          </div>
        </>
      )}
      {value.length > 0 && (
        <a href={youtubeWatchUrl(value[0])} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-accent-600">
          {t('googleAds.video.watch')} <ExternalLink className="h-3 w-3" />
        </a>
      )}
    </div>
  )
}
