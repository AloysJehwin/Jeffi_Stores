'use client'

import { useCallback, useMemo, useRef } from 'react'
import { flushSync } from 'react-dom'
import { pictureSpot, shapeOfRatio, withPicture, type PictureSpot, type SpotPicture } from '@/lib/showcase/spots'
import PictureDialog from './PictureDialog'
import type { useShowcaseDetails } from './useShowcaseDetails'

// The pictures of a Showcase's page as its preview and its visual editor change them: the place clicked there, and the
// details form the picture goes into (the form saves it, so a later autosave never writes the old one back).

export interface PictureDesk {
  siteId: string | null
  /** The preview is on screen. */
  shown: boolean
  /** Counts the saves of what the page shows: the preview draws it again. */
  saved: number
  spot: (id: string) => PictureSpot | null
  /** Puts a picture in a place and saves it; false when it could not be saved. */
  put: (id: string, pic: SpotPicture) => Promise<boolean>
}

export function usePictureDesk(d: Pick<ReturnType<typeof useShowcaseDetails>, 'form' | 'setForm' | 'saveNow' | 'site' | 'saved'>, shown: boolean): PictureDesk {
  const now = useRef(d)
  now.current = d
  const spot = useCallback((id: string) => pictureSpot(now.current.form.business, now.current.form.content, id), [])
  const put = useCallback(async (id: string, pic: SpotPicture) => {
    // Drawn at once, so the save below sends the form with the picture in it.
    flushSync(() => now.current.setForm(f => ({ ...f, content: withPicture(f.content, id, pic) })))
    return now.current.saveNow()
  }, [])
  const siteId = d.site?.id ?? null
  return useMemo(() => ({ siteId, shown, saved: d.saved, spot, put }), [siteId, shown, d.saved, spot, put])
}

/** A place clicked on the page, and the width ÷ height it has there. */
export interface PickedSpot {
  id: string
  ratio: number
}

/** The place in a preview's message, when it is one. */
export const spotIn = (d: { event?: unknown; spot?: unknown; ratio?: unknown } | null | undefined): PickedSpot | null =>
  d?.event === 'picture' && typeof d.spot === 'string' ? { id: d.spot, ratio: Number(d.ratio) || 0 } : null

export function SpotDialog({ desk, at, onClose, onPlaced }: { desk: PictureDesk; at: PickedSpot; onClose: () => void; onPlaced?: () => void }) {
  const spot = desk.spot(at.id)
  if (!spot) return null
  return (
    <PictureDialog
      // A card without its picture is measured whole: its own shape says nothing about the picture's.
      shape={spot.kind === 'service' && !spot.image ? 'landscape' : shapeOfRatio(at.ratio)}
      subject={spot.subject}
      own={spot.own}
      uploadKind={spot.kind === 'service' ? 'service' : 'work'}
      siteId={desk.siteId}
      onClose={onClose}
      onPick={async pic => {
        const ok = await desk.put(at.id, pic)
        if (ok) onPlaced?.()
        return ok
      }}
    />
  )
}
