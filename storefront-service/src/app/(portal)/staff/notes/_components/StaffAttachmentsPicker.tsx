'use client'

import { useRef } from 'react'
import { useTranslations } from 'next-intl'
import { X } from 'lucide-react'
import StaffVoiceMemo from './StaffVoiceMemo'
import { MAX_FILES, type StaffNoteDraft } from '@storefront/app/(portal)/staff/notes/_lib/useStaffNoteDraft'

export default function StaffAttachmentsPicker({ d, layout }: { d: StaffNoteDraft; layout: 'mobile' | 'desktop' }) {
  const t = useTranslations('portal.staffNotes')
  const tc = useTranslations('common')
  const galleryRef = useRef<HTMLInputElement>(null)
  const tile =
    'flex items-center justify-center py-4 rounded-xl border-2 border-dashed border-border-secondary text-sm font-medium cursor-pointer hover:bg-surface-secondary'
  return (
    <div className="space-y-4">
      <div>
        <label className="block text-sm font-medium mb-1.5">{t('photos')}</label>
        <div className={`grid gap-2 ${layout === 'mobile' ? 'grid-cols-2' : 'grid-cols-1'}`}>
          {layout === 'mobile' && (
            <label className={tile}>
              {t('takePhoto')}
              <input
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={e => {
                  d.addPhotos(e.target.files)
                  e.target.value = ''
                }}
              />
            </label>
          )}
          <label className={tile}>
            {layout === 'mobile' ? t('chooseGallery') : t('chooseDrop')}
            <input
              ref={galleryRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={e => {
                d.addPhotos(e.target.files)
                e.target.value = ''
              }}
            />
          </label>
        </div>
        {d.previews.length > 0 && (
          <div className={`grid gap-2 mt-3 ${layout === 'mobile' ? 'grid-cols-4' : 'grid-cols-5'}`}>
            {d.previews.map((p, i) => (
              <div key={i} className="relative aspect-square rounded-lg border border-border-default">
                <img src={p.url} alt="" className="w-full h-full rounded-[7px] object-cover" />
                <button
                  type="button"
                  onClick={() => d.removePhoto(i)}
                  aria-label={tc('actions.remove')}
                  title={tc('actions.remove')}
                  className="hit-44 absolute top-1 right-1 inline-flex w-6 h-6 items-center justify-center rounded-full bg-black/70 text-white"
                >
                  <X className="w-3.5 h-3.5" aria-hidden />
                </button>
              </div>
            ))}
          </div>
        )}
        <p className="text-xs text-foreground-muted mt-1">
          {t('attachmentsHint', { count: MAX_FILES })}
        </p>
      </div>
      <StaffVoiceMemo
        onRecorded={(blob, duration) => d.setAudio(blob ? { blob, duration } : null)}
        onTranscript={text => d.setBody(prev => (prev.trim() ? `${prev.trimEnd()}\n\n${text}` : text))}
      />
    </div>
  )
}
