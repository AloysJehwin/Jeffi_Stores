'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { useTranslations } from 'next-intl'
import ImgWithSkeleton from '@/components/ui/ImgWithSkeleton'
import GalleryPicker, { type GalleryImage } from '@/components/admin/GalleryPicker'
import AiMediaButton from '@/components/admin/ai/AiMediaButton'
import { AI_SIZE_PRESETS } from '@/lib/ai/media-features'

const MAX_FILE_BYTES = 5 * 1024 * 1024

interface LocalImage {
  file?: File
  previewUrl: string
  fileName: string
  fileSize?: number
  isPrimary?: boolean
  isExisting?: boolean
  isGallery?: boolean
  id?: string
}

interface ExistingImage {
  id: string
  image_url: string
  thumbnail_url: string
  file_name: string
  file_size: number
  is_primary: boolean
}

interface ImageUploadProps {
  productId: string
  maxImages?: number
  existingImages?: ExistingImage[]
  onImagesChange?: (
    files: File[],
    existingImagesToKeep: ExistingImage[],
    galleryImages: { id: string; isPrimary: boolean }[],
    orderedKeys: string[]
  ) => void
  /** Offers an AI image (saved to the gallery, then added like a gallery pick). */
  ai?: { defaultPrompt?: string }
}

export default function ImageUpload({
  maxImages = 5,
  existingImages = [],
  onImagesChange,
  ai,
}: Omit<ImageUploadProps, 'productId'> & { productId?: string }) {
  const t = useTranslations('admin.core')
  const tc = useTranslations('common')
  const [images, setImages] = useState<LocalImage[]>([])
  const [error, setError] = useState<string | null>(null)
  const [showGallery, setShowGallery] = useState(false)
  const dragIndex = useRef<number | null>(null)
  const dragOverIndex = useRef<number | null>(null)
  // Fire the initial onImagesChange exactly once, so the parent's existingImagesToKeep/
  // imageOrder reflect the real existing images from mount — otherwise a field-only
  // autosave (before the widget is touched) would report an empty image set.
  const didInitNotify = useRef(false)

  // Seeded again only when the saved pictures changed: a page refresh brings the same ones in a new list, and
  // pictures just picked must stay.
  const saved = existingImages.map(img => `${img.id}:${img.is_primary}`).join()
  useEffect(() => {
    if (existingImages && existingImages.length > 0) {
      const seeded = existingImages.map(img => ({
        id: img.id,
        previewUrl: img.thumbnail_url,
        fileName: img.file_name,
        fileSize: img.file_size,
        isPrimary: img.is_primary,
        isExisting: true,
      }))
      setImages(seeded)
      if (!didInitNotify.current) {
        didInitNotify.current = true
        notifyChange(seeded)
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saved])

  useEffect(() => {
    return () => {
      images.forEach(img => {
        if (!img.isExisting && img.previewUrl.startsWith('blob:')) {
          URL.revokeObjectURL(img.previewUrl)
        }
      })
    }
  }, [images])

  function notifyChange(updatedImages: LocalImage[]) {
    const newFiles = updatedImages.filter(img => img.file && !img.isGallery).map(img => img.file!)
    const galleryImgs = updatedImages
      .filter(img => img.isGallery && img.id)
      .map(img => ({ id: img.id!, isPrimary: img.isPrimary || false }))
    const existingToKeep = updatedImages
      .filter(img => img.isExisting && img.id)
      .map(img => {
        const original = existingImages.find(ei => ei.id === img.id)!
        return { ...original, is_primary: img.isPrimary || false }
      })
      .filter(Boolean)

    let fileIndex = 0
    const orderedKeys = updatedImages.map(img => {
      if (img.isExisting && img.id) return `existing:${img.id}`
      if (img.isGallery && img.id) return `gallery:${img.id}`
      return `file:${fileIndex++}`
    })

    onImagesChange?.(newFiles, existingToKeep, galleryImgs, orderedKeys)
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || [])
    if (files.length === 0) return
    if (images.length + files.length > maxImages) {
      setError(t('images.upload.limit', { count: maxImages }))
      return
    }
    const oversized = files.filter(f => f.size > MAX_FILE_BYTES)
    if (oversized.length > 0) {
      setError(t('images.upload.tooLarge', { name: oversized[0].name }))
      return
    }
    setError(null)
    const newImages: LocalImage[] = files.map((file, index) => ({
      file,
      previewUrl: URL.createObjectURL(file),
      fileName: file.name,
      fileSize: file.size,
      isPrimary: images.length === 0 && index === 0,
      isExisting: false,
    }))
    const updated = [...images, ...newImages]
    setImages(updated)
    notifyChange(updated)
    e.target.value = ''
  }

  function handleRemoveImage(index: number) {
    const img = images[index]
    if (!img.isExisting && img.previewUrl.startsWith('blob:')) URL.revokeObjectURL(img.previewUrl)
    const updated = images.filter((_, i) => i !== index)
    if (updated.length > 0 && !updated.some(i => i.isPrimary)) updated[0].isPrimary = true
    setImages(updated)
    notifyChange(updated)
  }

  function handleSetPrimary(index: number) {
    const updated = images.map((img, i) => ({ ...img, isPrimary: i === index }))
    setImages(updated)
    notifyChange(updated)
  }

  function handleDragStart(index: number) {
    dragIndex.current = index
  }

  function handleDragEnter(index: number) {
    dragOverIndex.current = index
  }

  function handleDragEnd() {
    const from = dragIndex.current
    const to = dragOverIndex.current
    if (from === null || to === null || from === to) {
      dragIndex.current = null
      dragOverIndex.current = null
      return
    }
    const updated = [...images]
    const [moved] = updated.splice(from, 1)
    updated.splice(to, 0, moved)
    dragIndex.current = null
    dragOverIndex.current = null
    setImages(updated)
    notifyChange(updated)
  }

  function moveImage(from: number, to: number) {
    if (from === to || from < 0 || to < 0 || from >= images.length || to >= images.length) return
    const updated = [...images]
    const [moved] = updated.splice(from, 1)
    updated.splice(to, 0, moved)
    setImages(updated)
    notifyChange(updated)
  }

  const openGallery = useCallback(() => {
    setShowGallery(true)
  }, [])

  function handleUseGalleryImages(picked: GalleryImage[]) {
    setShowGallery(false)
    const slotsLeft = maxImages - images.length
    if (slotsLeft <= 0) {
      setError(t('images.upload.limit', { count: maxImages }))
      return
    }
    const existingIds = new Set(images.filter(i => i.id).map(i => i.id!))
    const toAdd = picked.filter(g => !existingIds.has(g.id)).slice(0, slotsLeft)
    const newImgs: LocalImage[] = toAdd.map((gimg, idx) => ({
      previewUrl: gimg.thumbnail_url || gimg.image_url,
      fileName: gimg.custom_name || gimg.file_name || 'gallery-image.png',
      fileSize: gimg.file_size ?? undefined,
      isPrimary: images.length === 0 && idx === 0,
      isGallery: true,
      id: gimg.id,
    }))
    const updated = [...images, ...newImgs]
    setImages(updated)
    notifyChange(updated)
    if (picked.length > slotsLeft) {
      setError(t('images.upload.slotsLeft', { count: slotsLeft }))
    } else {
      setError(null)
    }
  }

  const canUploadMore = images.length < maxImages

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-0">
        <div>
          <h3 className="text-sm font-medium text-foreground-secondary">{t('images.upload.title')}</h3>
          <p className="text-xs text-foreground-muted mt-1">
            {t('images.upload.description', { count: maxImages })}
          </p>
        </div>
        {canUploadMore && (
          <div className="flex flex-wrap gap-2">
            {ai && (
              <AiMediaButton
                feature="product_image"
                sizes={[AI_SIZE_PRESETS.square, AI_SIZE_PRESETS.portrait]}
                defaultPrompt={ai.defaultPrompt}
                saveToGallery
                onPick={img => {
                  if (img.galleryId)
                    handleUseGalleryImages([
                      { id: img.galleryId, image_url: img.url, thumbnail_url: null, file_name: 'ai-image.png' },
                    ])
                }}
              />
            )}
            <button
              type="button"
              onClick={openGallery}
              className="px-4 h-control whitespace-nowrap bg-surface-secondary hover:bg-surface-elevated border border-border-default text-foreground-secondary rounded-lg text-sm font-semibold transition-colors"
            >
              {t('images.chooseFromGallery')}
            </button>
            <label className="cursor-pointer">
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                multiple
                onChange={handleFileChange}
                className="hidden"
              />
              <span className="inline-flex h-control items-center whitespace-nowrap px-4 bg-accent-500 hover:bg-accent-600 text-white rounded-lg text-sm font-semibold transition-colors">
                {t('images.upload.select')}
              </span>
            </label>
          </div>
        )}
      </div>

      {error && (
        <div className="p-3 bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-800 rounded-lg text-red-800 dark:text-red-300 text-sm">
          {error}
        </div>
      )}

      {images.length > 0 && (
        <div>
          <p className="text-xs text-foreground-muted mb-2">
            {t.rich('images.upload.reorderHint', {
              wide: c => <span className="hidden sm:inline">{c}</span>,
              narrow: c => <span className="sm:hidden">{c}</span>,
            })}
          </p>
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
            {images.map((image, index) => (
              <div
                key={index}
                className="relative group cursor-grab active:cursor-grabbing"
                draggable
                onDragStart={() => handleDragStart(index)}
                onDragEnter={() => handleDragEnter(index)}
                onDragEnd={handleDragEnd}
                onDragOver={e => e.preventDefault()}
              >
                <div className="aspect-square rounded-lg overflow-hidden border-2 border-border-default hover:border-accent-500 transition-colors select-none">
                  <ImgWithSkeleton
                    src={image.previewUrl}
                    alt={image.fileName}
                    className="w-full h-full object-cover pointer-events-none"
                  />
                </div>
                {image.isPrimary && (
                  <div className="absolute top-2 start-2 bg-accent-500 text-white text-xs px-2 py-1 rounded">
                    {t('images.upload.primary')}
                  </div>
                )}
                <div className="absolute top-2 end-2 bg-black/50 text-white text-xs w-5 h-5 rounded-full flex items-center justify-center font-bold">
                  {index + 1}
                </div>
                {images.length > 1 && (
                  <div className="absolute inset-x-2 bottom-2 flex justify-between sm:opacity-0 sm:group-hover:opacity-100 sm:transition-opacity">
                    <button
                      type="button"
                      onClick={() => moveImage(index, index - 1)}
                      disabled={index === 0}
                      className="w-7 max-md:w-control h-7 max-md:h-control flex items-center justify-center rounded-full bg-black/60 text-white text-xs leading-none disabled:opacity-30"
                      title={t('images.moveLeft')}
                      aria-label={t('images.moveImageLeft')}
                    >
                      ◀
                    </button>
                    <button
                      type="button"
                      onClick={() => moveImage(index, index + 1)}
                      disabled={index === images.length - 1}
                      className="w-7 max-md:w-control h-7 max-md:h-control flex items-center justify-center rounded-full bg-black/60 text-white text-xs leading-none disabled:opacity-30"
                      title={t('images.moveRight')}
                      aria-label={t('images.moveImageRight')}
                    >
                      ▶
                    </button>
                  </div>
                )}
                <div className="absolute inset-x-0 top-8 bottom-12 sm:inset-0 bg-black bg-opacity-40 sm:bg-opacity-0 sm:group-hover:bg-opacity-40 transition-opacity rounded-lg flex items-center justify-center gap-2">
                  {!image.isPrimary && (
                    <button
                      type="button"
                      onClick={() => handleSetPrimary(index)}
                      className="px-3 h-control-sm bg-white text-gray-800 rounded text-xs font-semibold hover:bg-gray-100 transition-all sm:opacity-0 sm:group-hover:opacity-100"
                    >
                      {t('images.upload.setPrimary')}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleRemoveImage(index)}
                    className="px-3 h-control-sm bg-red-600 text-white rounded text-xs font-semibold hover:bg-red-700 transition-all sm:opacity-0 sm:group-hover:opacity-100"
                  >
                    {tc('actions.remove')}
                  </button>
                </div>
                <p className="text-xs text-foreground-secondary mt-1 truncate" title={image.fileName}>{image.fileName}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {images.length === 0 && (
        <div className="border-2 border-dashed border-border-secondary rounded-lg p-12 text-center">
          <svg
            className="mx-auto h-12 w-12 text-foreground-muted"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"
            />
          </svg>
          <p className="mt-2 text-sm text-foreground-secondary">{t('images.upload.empty')}</p>
        </div>
      )}

      {showGallery && (
        <GalleryPicker
          mode="multi"
          maxSelect={Math.max(0, maxImages - images.length)}
          onClose={() => setShowGallery(false)}
          onConfirm={handleUseGalleryImages}
        />
      )}
    </div>
  )
}
