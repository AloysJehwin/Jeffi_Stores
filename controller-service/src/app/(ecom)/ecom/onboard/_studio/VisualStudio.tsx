'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { ImagePlus } from 'lucide-react'
import type { Block, CodeNode, PageDoc } from '@jeffi/site-blocks'
import SiteEditor from '@/components/site-editor/SiteEditor'
import type { SaveResult, SiteEditorHost } from '@/components/site-editor/host'
import { SHOWCASE_PAGE_KEY } from '@/lib/showcase/types'
import { shapeOfAspect } from '@/lib/showcase/spots'
import { readPrice, type Priced } from '../../_ui/shown-price'
import ImageField from '../showcase/_builder/ImageField'
import { SpotDialog, spotIn, type PickedSpot, type PictureDesk } from '../showcase/_builder/usePictureDesk'
import { secondaryBtn } from '../ui'
import { previewSrc, studioUrl, type SessionView } from './api'
import { changePrice, sentChange, type ChangeAllowance } from './change-price'

// The Showcase studio's host for the visual editor (components/site-editor), while site_settings site_editor_enabled
// is on: the session's one page, for the session's own site. It loads and saves through /studio/design (which
// compiles every tree again), draws on the studio preview in editor mode, and chooses pictures in the Details step's
// dialog: those written in the page, and (`pictures`) those it takes from the site's content, from their buttons on the
// canvas or the side panel. Publishing stays the studio's own step.

// i18n-keys: controller.ecom.studio.visual.*
/** What an AI change costs now: the week's free ones, then the correction price from the AI wallet. */
export const aiNoteOf = (a: ChangeAllowance, t: (key: any, values?: any) => string) =>
  a.correctionsLeft > 0 ? t('studio.visual.freeChanges', { count: a.correctionsLeft }) : t('studio.visual.paidChange', { price: changePrice(a).text })

export default function VisualStudio({ session, allowance: initial, pictures, onClose }: { session: SessionView; allowance: ChangeAllowance; pictures?: PictureDesk; onClose: () => void }) {
  const t = useTranslations('controller.ecom')
  const locale = useLocale()
  const site = session.site_id
  const [allowance, setAllowance] = useState(initial)
  const root = useRef<HTMLDivElement>(null)
  const [spot, setSpot] = useState<PickedSpot | null>(null)
  const canPick = !!pictures
  // The canvas's picture buttons (PreviewBridge): on as soon as it is ready, and what they open.
  useEffect(() => {
    if (!canPick) return
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== window.location.origin || e.data?.type !== 'studio-preview') return
      const frame = [...(root.current?.querySelectorAll('iframe') ?? [])].find(f => f.contentWindow === e.source)
      if (!frame) return
      if (e.data.event === 'ready') frame.contentWindow?.postMessage({ type: 'studio-preview', pictures: true }, window.location.origin)
      else if (e.data.event === 'picture') setSpot(spotIn(e.data))
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [canPick])
  const host = useMemo<SiteEditorHost>(() => {
    const url = (path = 'design') => studioUrl(path, site ? { site } : {})
    return {
      title: t('studio.visual.title'),
      previewUrl: previewSrc(session.id, SHOWCASE_PAGE_KEY, 'desktop', 0, { editor: '1' }),
      canWrite: true,
      theme: session.theme,
      async load() {
        const res = await fetch(url(), { cache: 'no-store' })
        if (!res.ok) return null
        return ((await res.json()) as { doc: PageDoc }).doc
      },
      async save(doc): Promise<SaveResult> {
        const res = await fetch(url(), { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ doc }) })
        const data = (await res.json().catch(() => ({}))) as { doc?: PageDoc; error?: string }
        return res.ok && data.doc ? { ok: true, doc: data.doc } : { ok: false, error: data.error || t('studio.visual.saveFailed') }
      },
      aiNote: aiNoteOf(allowance, t),
      // One AI correction: free within the day's allowance, else at the price shown here.
      async changeWithAi({ block, ids, instruction }) {
        const res = await fetch(url('design/ai'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ blockId: block, ids, instruction, ...(allowance.correctionsLeft > 0 ? {} : sentChange(allowance)) }),
        })
        const data = (await res.json().catch(() => ({}))) as { tree?: CodeNode; changed?: string[]; allowance?: ChangeAllowance; error?: string } & Partial<Priced>
        const now = readPrice(data, locale)
        if (data.allowance) setAllowance(data.allowance)
        else if (now) setAllowance(a => ({ ...a, correctionsLeft: 0, correctionPriceInr: data.priceInr ?? a.correctionPriceInr, correctionPrice: data.price ? now : undefined }))
        return res.ok && data.tree ? { ok: true as const, tree: data.tree, changed: data.changed ?? [] } : { ok: false as const, error: data.error || t('studio.visual.changeFailed') }
      },
      // The day's free AI help (a picture is a stock photo first).
      async elementAi(p) {
        const res = await fetch(url('design/element'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(p) })
        const data = (await res.json().catch(() => ({}))) as { text?: string; url?: string; alt?: string | null; credit?: unknown; error?: string }
        return res.ok ? { ok: true as const, ...data } : { ok: false as const, error: data.error || t('studio.visual.elementFailed') }
      },
      // The block as last saved (the editor saves before a conversion runs).
      async convertBlock(block) {
        const res = await fetch(url('design/convert'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ blockId: block.id }) })
        const data = (await res.json().catch(() => ({}))) as { block?: Block; error?: string }
        return res.ok && data.block ? { ok: true as const, block: data.block } : { ok: false as const, error: data.error || t('studio.visual.convertFailed') }
      },
      renderImagePicker: ({ value, disabled, subject, aspect, onPick }) =>
        disabled ? null : (
          <ImageField
            value={value || null}
            onChange={u => u && onPick(u)}
            onPicture={p => onPick(p.image, { alt: p.alt, credit: p.credit })}
            subject={subject || pictures?.spot('page:0')?.subject}
            shape={shapeOfAspect(aspect)}
            kind="work"
            label={t('showcase.picture.add')}
            siteId={site}
            className="h-24 w-24"
          />
        ),
      renderDataPicture: id => {
        const at = pictures?.spot(id)
        return at ? (
          <div className="flex flex-wrap items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {at.image && <img src={at.image} alt="" className="h-16 w-20 rounded-lg border border-border-default object-cover" />}
            <button type="button" onClick={() => setSpot({ id, ratio: 0 })} className={`${secondaryBtn} px-4 py-2 max-md:min-h-control`}>
              <ImagePlus className="h-4 w-4" /> {at.image ? t('showcase.picture.change') : t('showcase.picture.add')}
            </button>
          </div>
        ) : null
      },
      dataVersion: pictures?.saved,
      onClose,
      closeLabel: t('studio.visual.done'),
    }
  }, [session.id, session.theme, site, onClose, allowance, pictures, t, locale])

  return (
    <div ref={root}>
      <SiteEditor host={host} />
      {spot && pictures && <SpotDialog desk={pictures} at={spot} onClose={() => setSpot(null)} />}
    </div>
  )
}
