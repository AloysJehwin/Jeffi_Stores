'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { formatNumber } from '@jeffi/i18n'
import { Loader2, RefreshCw, Video } from 'lucide-react'
import { Dialog } from '@/components/admin/kit'
import GalleryPicker from '@/components/admin/GalleryPicker'
import MediaChoices from './MediaChoices'
import MediaFooter from './MediaFooter'
import PresetChipRow from './PresetChipRow'
import { intoView, useMade, useRecord } from './useMade'
import { useCanUseAi, useCanWrite } from '@/contexts/AdminScopesContext'
import { useToast } from '@/contexts/ToastContext'
import AdminSelect from '@/components/admin/AdminSelect'
import AIEnrichButton from '@/components/admin/AIEnrichButton'
import { aiFieldScope } from '@/lib/auth/ai-scope'
import { aiFeatureLabel } from '@/lib/ai/feature-labels'
import { ap } from '@/lib/shared/admin-path'
import { AI_VIDEO_DURATIONS, type AiVideoAspect, type AiVideoFeature } from '@/lib/ai/media-features'

export interface AiVideoPick {
  url: string
  galleryVideoId?: string | null
  durationSec?: number | null
  /** The image the video started from (the gallery poster), when there was one. */
  posterUrl?: string | null
}

interface Props {
  feature?: AiVideoFeature
  /** Area whose :write scope gates the button; defaults from the feature. */
  scope?: string
  defaultPrompt?: string
  /** What the clip is of (product or store name); fills the sample prompts. */
  subject?: string
  /** Image-to-video source; `referenceImageUrl` wins over `defaultImageUrl`. */
  defaultImageUrl?: string
  referenceImageUrl?: string
  defaultAspect?: AiVideoAspect
  onPick: (video: AiVideoPick) => void
  /** Logged on the usage row (slide id, offer id). */
  usageRef?: string
  compact?: boolean
  label?: string
  /** Replaces the trigger's classes (to match a sibling control). */
  triggerClassName?: string
}

const SCOPE_BY_FEATURE: Record<AiVideoFeature, string> = {
  social_video: 'social',
  homepage_video: 'settings',
  offer_video: 'coupons',
  template_video: 'templates',
}

const ASPECT_OPTIONS: { value: AiVideoAspect; label: string }[] = [
  { value: '9:16', label: '9:16 (vertical)' }, // i18n-ignore
  { value: '16:9', label: '16:9 (wide)' }, // i18n-ignore
  { value: '1:1', label: '1:1 (square)' }, // i18n-ignore
]

const EVERY_MS = 6000

const ratioOf = (aspect: AiVideoAspect) => {
  const [w, h] = aspect.split(':').map(Number)
  return w / h
}

/** A video being made, with what its answer leaves out. */
interface Job {
  jobId: string
  usageId?: string
  /** What it was said to cost. */
  priceInr: number | null
  /** The image it starts from. */
  from: string | null
  ratio: number
  prompt: string
}

/**
 * Asks for a video until it is ready or has failed; null when it can't be reached: ten minutes, or five answers missing
 * in a row while someone is there (`alone` says no) to ask again. The server stores a video only when it is asked for it.
 */
async function follow(feature: AiVideoFeature, job: Job, wait: number, onStatus: (status: 'queued' | 'running') => void, alone: () => boolean) {
  const qs = new URLSearchParams({ feature })
  if (job.usageId) qs.set('usageId', job.usageId)
  for (let asked = 0, missed = 0; asked < 100 && (missed < 5 || alone()); asked++) {
    await new Promise(r => setTimeout(r, asked ? EVERY_MS : wait))
    const j = await fetch(`/api/admin/ai/video/${encodeURIComponent(job.jobId)}?${qs}`, { credentials: 'include' })
      .then(r => (r.ok ? r.json() : null))
      .catch(() => null)
    missed = j ? 0 : missed + 1
    if (j?.status === 'done' || j?.status === 'failed') return j
    if (j) onStatus(j.status)
  }
  return null
}

export default function AiVideoButton({
  feature = 'social_video',
  scope,
  defaultPrompt = '',
  subject,
  defaultImageUrl,
  referenceImageUrl,
  defaultAspect = '9:16',
  onPick,
  usageRef,
  compact,
  label,
  triggerClassName,
}: Props) {
  const area = scope ?? SCOPE_BY_FEATURE[feature]
  const canWrite = useCanWrite(area)
  const canUseAi = useCanUseAi(area)
  const t = useTranslations('admin.customers')
  // Null until it is opened once; from then on the pop-up stays mounted and keeps what it made.
  const [open, setOpen] = useState<boolean | null>(null)
  const record = useRecord(usageRef)
  if (!canWrite || !canUseAi) return null
  const btnCls =
    triggerClassName ??
    (compact
      ? 'max-md:relative max-md:hit-44 inline-flex items-center gap-1 text-xs text-accent-600 hover:text-accent-700'
      : 'control-md inline-flex items-center gap-1.5 border border-border-default text-xs font-semibold text-foreground hover:bg-surface-secondary')
  return (
    <>
      {/* phone-controls: keep (btnCls: control-md, or a text button with a 44 px tap area) */}
      <button type="button" onClick={() => setOpen(true)} className={btnCls}>
        <Video className="w-3.5 h-3.5" />
        {label || t('ai.video.trigger')}
      </button>
      {open !== null && (
        <VideoDialog
          key={record}
          open={open}
          feature={feature}
          area={area}
          defaultPrompt={defaultPrompt}
          subject={subject}
          defaultImageUrl={referenceImageUrl ?? defaultImageUrl}
          defaultAspect={defaultAspect}
          usageRef={usageRef}
          onPick={onPick}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  )
}

function VideoDialog({
  open,
  feature,
  area,
  defaultPrompt = '',
  subject,
  defaultImageUrl = '',
  defaultAspect,
  usageRef,
  onPick,
  onClose,
}: {
  open: boolean
  feature: AiVideoFeature
  area: string
  defaultPrompt?: string
  subject?: string
  defaultImageUrl?: string
  defaultAspect: AiVideoAspect
  usageRef?: string
  onPick: (video: AiVideoPick) => void
  onClose: () => void
}) {
  const { showToast } = useToast()
  const t = useTranslations('admin.customers')
  // Null until they are changed: they follow the field they are for.
  const [typed, setTyped] = useState<string | null>(null)
  const [source, setImageUrl] = useState<string | null>(null)
  const [aspectKey, setAspect] = useState<AiVideoAspect | null>(null)
  const prompt = typed ?? defaultPrompt
  const imageUrl = source ?? defaultImageUrl
  const aspect = aspectKey ?? defaultAspect
  const [durationSec, setDurationSec] = useState<number>(4)
  const [uploading, setUploading] = useState(false)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [stage, setStage] = useState<'starting' | 'queued' | 'running' | null>(null)
  // A job that stopped answering: it is paid for, so it can be asked for again until another one has started.
  const [unanswered, setUnanswered] = useState<Job | null>(null)
  const lost = stage ? null : unanswered
  const [error, setError] = useState<string | null>(null)
  const [walletNotice, setWalletNotice] = useState<{ balanceInr: number; neededInr: number } | null>(null)
  const [price, setPrice] = useState<number | null>(null)
  const [perSecond, setPerSecond] = useState<number | null>(null)
  const [charged, setCharged] = useState<number | null>(null)
  const { made, fresh, chosen, setChosen, add, at } = useMade<{ video: AiVideoPick; prompt: string; ratio: number }>(open)

  useEffect(() => {
    if (!open) return
    let cancelled = false
    fetch(`/api/admin/ai/price?feature=${feature}`, { credentials: 'include' })
      .then(r => r.json())
      .then(j => !cancelled && setPerSecond(typeof j.priceInr === 'number' ? j.priceInr : null))
      .catch(() => !cancelled && setPerSecond(null))
    return () => {
      cancelled = true
    }
  }, [feature, open])

  const close = () => {
    setPickerOpen(false)
    setError(null)
    setWalletNotice(null)
    setCharged(null)
    onClose()
  }

  async function uploadToGallery() {
    const u = imageUrl.trim()
    if (!u) return
    setUploading(true)
    setError(null)
    try {
      const res = await fetch('/api/gallery/upload', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageUrl: u }),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j.error || t('ai.video.uploadFailed'))
      if (typeof j.image_url === 'string') setImageUrl(j.image_url)
      showToast(t('ai.video.galleryAdded'), 'success')
    } catch (e) {
      setError((e as Error).message || t('ai.video.uploadFailed'))
    } finally {
      setUploading(false)
    }
  }

  const fail = (why: string) => {
    setError(why)
    if (at.current !== 'open') showToast(why, 'error')
  }

  async function generate() {
    if (prompt.trim().length < 3) {
      setError(t('ai.video.describe'))
      return
    }
    setStage('starting')
    setError(null)
    setWalletNotice(null)
    setPrice(null)
    setCharged(null)
    const from = imageUrl.trim()
    let job: Job
    try {
      const res = await fetch('/api/admin/ai/video', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ feature, prompt: prompt.trim(), imageUrl: from || undefined, aspect, durationSec, ref: usageRef }),
      })
      const j = await res.json().catch(() => ({}))
      if (res.status === 402) {
        setWalletNotice({ balanceInr: j.balanceInr ?? 0, neededInr: j.neededInr ?? 0 })
        setStage(null)
        if (at.current !== 'open') showToast(t('ai.video.startFailed'), 'error')
        return
      }
      if (!res.ok || typeof j.jobId !== 'string') throw new Error(j.error || t('ai.video.startFailed'))
      job = { jobId: j.jobId, usageId: j.usageId, priceInr: typeof j.estimatedPriceInr === 'number' ? j.estimatedPriceInr : null, from: from || null, ratio: ratioOf(aspect), prompt: prompt.trim() }
    } catch (e) {
      setStage(null)
      return fail((e as Error).message || t('ai.video.startFailed'))
    }
    await watch(job, EVERY_MS)
  }

  /** Goes on when the pop-up, or its page, is closed: the video is paid for, and asking for it is what saves it. */
  async function watch(job: Job, wait: number) {
    setUnanswered(null)
    setError(null)
    setPrice(job.priceInr)
    setStage('queued')
    const j = await follow(feature, job, wait, setStage, () => at.current === 'gone')
    setStage(null)
    if (!j) {
      setUnanswered(job)
      if (at.current === 'closed') showToast(t('ai.video.lost'), 'error')
      return
    }
    if (j.status === 'failed' || !j.videoUrl) return fail(j.error || t('ai.video.failed'))
    const video: AiVideoPick = { url: j.videoUrl, galleryVideoId: j.galleryVideoId ?? null, durationSec: j.durationSec ?? null, posterUrl: j.posterUrl ?? job.from }
    add([{ video, prompt: job.prompt, ratio: job.ratio }])
    setCharged(typeof j.priceInr === 'number' ? j.priceInr : job.priceInr)
    if (at.current !== 'open') showToast(t('ai.video.ready'), 'success')
  }

  function takeOver(ids: string[]) {
    const picked = made.find(m => m.id === ids[0])
    if (!picked) return
    onPick(picked.item.video)
    showToast(t('ai.video.added'), 'success')
    close()
  }

  const total = perSecond == null ? null : perSecond * durationSec
  const note = stage && (
    <>
      {stage === 'starting' ? t('ai.video.starting') : stage === 'queued' ? t('ai.video.queued') : t('ai.video.rendering')}
      {price != null && ` ${t('ai.video.aboutPrice', { price: price.toFixed(2) })}`}
    </>
  )

  return (
    <>
      <Dialog
        open={open}
        onClose={close}
        size="lg"
        zIndex="z-[200]"
        title={<span className="flex items-center gap-2"><Video className="h-4 w-4 text-accent-500" />{t('ai.video.title')}</span>}
        footer={
          <MediaFooter
            running={stage && t('ai.generating')}
            again={made.length || lost ? { label: total ? t('ai.againPrice', { price: total.toFixed(2) }) : t('ai.again'), onClick: generate } : undefined}
            main={
              made.length
                ? { label: t('ai.video.use'), onClick: () => takeOver(chosen) }
                : lost
                  ? { label: t('ai.video.check'), onClick: () => watch(lost, 0), icon: RefreshCw }
                  : { label: t('ai.generate'), onClick: generate }
            }
            closeLabel={t('ai.close')}
            onClose={close}
          />
        }
      >
        <p role="status" className="sr-only">
          {stage ? t('ai.generating') : made.length ? t('ai.video.ready') : ''}
        </p>
        <div className="space-y-3">
          {walletNotice && (
            <div role="alert" ref={intoView} className="rounded-lg border border-amber-500/50 bg-amber-50 p-3 text-xs text-amber-900 dark:bg-amber-900/20 dark:text-amber-200">
              {t.rich('ai.walletLow', {
                balance: walletNotice.balanceInr.toFixed(2),
                needed: walletNotice.neededInr.toFixed(2),
                link: c => <a href={ap('/admin/wallet')} className="underline">{c}</a>,
              })}
            </div>
          )}
          {lost && (
            <p role="alert" ref={intoView} className="text-xs text-red-600">
              {t('ai.video.lost')}{' '}
              {made.length > 0 && (
                <button type="button" onClick={() => watch(lost, 0)} className="relative font-semibold underline max-md:hit-44">
                  {t('ai.video.check')}
                </button>
              )}
            </p>
          )}
          {error && <p role="alert" ref={intoView} className="text-xs text-red-600 [overflow-wrap:anywhere]">{error}</p>}
          {(stage || made.length > 0) && (
            <MediaChoices
              items={made.map(({ id, item: { video, prompt: alt, ratio } }) => ({ id, url: video.url, alt, ratio, video: true, poster: video.posterUrl }))}
              fresh={fresh}
              chosen={chosen}
              onChosen={setChosen}
              making={stage && { places: 1, ratio: ratioOf(aspect), note }}
              onUse={stage ? undefined : takeOver}
              words={{
                group: t('ai.video.choices'),
                earlier: t('ai.earlier'),
                nth: (n, of) => t('ai.video.nth', { n: formatNumber(n), total: formatNumber(of) }),
                size: (width, height) => t('ai.px', { width: String(width), height: String(height) }),
              }}
              note={charged != null && <span data-testid="ai-charge">{charged > 0 ? t('ai.charged', { amount: charged.toFixed(2) }) : t('ai.noCharge')}</span>}
            />
          )}
          <PresetChipRow kind="video" feature={feature} subject={subject} onPick={(next: string) => setTyped(next)} />
          <div>
            <label className="mb-1 block text-xs font-medium text-foreground-secondary">{t('ai.video.promptLabel')}</label>
            <AIEnrichButton
              fieldLabel="Video prompt"
              value={prompt}
              onChange={setTyped}
              scope={aiFieldScope(area)}
              format="video_prompt"
              context={[`Video for: ${aiFeatureLabel(feature)}`, `Aspect ${aspect}, ${durationSec} seconds`, imageUrl.trim() && 'Animates a starting image', defaultPrompt && defaultPrompt !== prompt && `Original idea: ${defaultPrompt}`].filter(Boolean).join('. ')}
              maxLength={2000}
              write
              multiline
            >
              <textarea
                value={prompt}
                onChange={e => setTyped(e.target.value)}
                rows={3}
                className="w-full rounded-lg border border-border-default bg-surface-primary px-3 py-2 pe-16 text-sm"
              />
            </AIEnrichButton>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-foreground-secondary">{t('ai.video.fromImage')}</label>
            <div className="flex flex-wrap gap-2">
              <input
                value={imageUrl}
                onChange={e => setImageUrl(e.target.value)}
                placeholder="https://..."
                className="field-md min-w-0 flex-1 border border-border-default bg-surface-primary"
              />
              <button
                type="button"
                onClick={uploadToGallery}
                disabled={uploading || !imageUrl.trim()}
                className="control-md shrink-0 border border-border-default text-xs font-semibold hover:bg-surface-secondary disabled:opacity-50"
              >
                {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : t('ai.video.upload')}
              </button>
              <button
                type="button"
                onClick={() => setPickerOpen(true)}
                className="control-md shrink-0 border border-border-default text-xs font-semibold hover:bg-surface-secondary"
              >
                {t('ai.video.pickGallery')}
              </button>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-foreground-secondary">{t('ai.video.aspect')}</label>
              <AdminSelect md
                className="w-full"
                ariaLabel={t('ai.video.aspect')}
                value={aspect}
                onChange={val => setAspect(val as AiVideoAspect)}
                options={ASPECT_OPTIONS}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-foreground-secondary">{t('ai.video.duration')}</label>
              <AdminSelect md
                className="w-full"
                ariaLabel={t('ai.video.duration')}
                value={String(durationSec)}
                onChange={val => setDurationSec(Number(val))}
                options={AI_VIDEO_DURATIONS.map(d => ({ value: String(d), label: String(d) }))}
              />
            </div>
          </div>
          {total != null && (
            <p className="text-xs text-foreground-muted" data-testid="ai-price">
              {total > 0 ? t('ai.video.estimate', { price: total.toFixed(2), seconds: String(durationSec) }) : t('ai.noCharge')}
            </p>
          )}
        </div>
      </Dialog>
      {open && pickerOpen && (
        <GalleryPicker
          mode="single"
          onConfirm={imgs => {
            if (imgs[0]) setImageUrl(imgs[0].image_url)
            setPickerOpen(false)
          }}
          onClose={() => setPickerOpen(false)}
        />
      )}
    </>
  )
}
