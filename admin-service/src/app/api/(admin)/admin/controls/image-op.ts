import { getTranslations } from 'next-intl/server'
import { queryMany } from '@/lib/shared/db'
import { copyGalleryImageToProduct, getImportFile, uploadImportFile, uploadProductImage } from '@/lib/shared/s3'
import { syncLegacyImagesToMedia } from '@/lib/catalog/product-media'
import type { Db } from '@/lib/catalog/controls-log'
import type { ImageSlotRow, OpResult } from './product-ops'

// set_images: one image slot (1-based) replaced on every selected product that has it. The upload is staged in
// storage when the job starts, so a job resumed after a restart still has it. Old objects are never deleted, so a
// rollback puts the old rows back as they were, in place of the row the job made while that still holds the slot.

const IMG_BUCKET = process.env.S3_BUCKET_NAME || 'jeffi-stores-bucket'
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp']
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

type Gallery = {
  s3_key: string
  s3_thumbnail_key: string
  file_name: string
  file_size: number | null
  mime_type: string | null
  width: number | null
  height: number | null
}
export type ImageOptions = { slot: number; alt: string | null; upload?: { key: string; name: string; type: string }; gallery?: Gallery }
export type ImageJob = { ids: string[]; skipped: number; slot: number; alt: string | null; file: File | null; gallery: Gallery | null }

type Refusal = { error: string; status: number }
type Acquired = {
  url: string
  thumbnailUrl: string
  s3Key: string
  s3ThumbnailKey: string
  fileName: string
  fileSize: number | null
  mimeType: string | null
  width: number | null
  height: number | null
}

/** Reads and checks the form: the slot, the image, and the products that have that slot. Nothing is stored yet. */
export async function readImageForm(form: FormData): Promise<ImageJob | Refusal> {
  const t = await getTranslations('admin.core')
  if (String(form.get('operation') || '') !== 'set_images') return { error: t('api.controls.unsupportedMultipart'), status: 400 }
  let ids: unknown
  try {
    ids = JSON.parse(String(form.get('product_ids') || '[]'))
  } catch {
    ids = []
  }
  if (!Array.isArray(ids) || !ids.length) return { error: t('api.controls.productIdsRequired'), status: 400 }
  const slot = parseInt(String(form.get('slot') || '1'), 10)
  if (!Number.isFinite(slot) || slot < 1) return { error: t('api.controls.invalidImageSlot'), status: 400 }
  const alt = (form.get('alt_text') as string | null)?.trim() || null
  const upload = form.get('image_0')
  const file = upload instanceof File && upload.size > 0 ? upload : null
  const galleryId = (form.get('gallery_image_id') as string | null)?.trim() || null
  if (!file && !galleryId) return { error: t('api.controls.imageRequired'), status: 400 }
  if (file && !IMAGE_TYPES.includes(file.type)) return { error: t('controls.images.badType', { name: file.name }), status: 400 }
  let gallery: Gallery | null = null
  if (!file && galleryId) {
    gallery =
      (
        await queryMany<Gallery>(
          `SELECT s3_key, s3_thumbnail_key, file_name, file_size, mime_type, width, height FROM gallery_images WHERE id = $1`,
          [galleryId]
        )
      )[0] ?? null
    if (!gallery) return { error: t('api.controls.galleryImageNotFound'), status: 404 }
  }
  const unique = [...new Set(ids.map(String))].filter(id => UUID.test(id))
  const have = new Set(
    (
      await queryMany<{ product_id: string }>(
        `SELECT DISTINCT product_id FROM product_images WHERE product_id = ANY($1::uuid[]) AND display_order = $2`,
        [unique, slot - 1]
      )
    ).map(r => r.product_id)
  )
  const targets = unique.filter(id => have.has(id))
  if (!targets.length) return { error: t('api.controls.noImageInSlot', { slot }), status: 400 }
  return { ids: targets, skipped: unique.length - targets.length, slot, alt, file, gallery }
}

/** Stages the upload; the job keeps only where it is. */
export async function stageImage(job: ImageJob): Promise<ImageOptions> {
  if (!job.file) return { slot: job.slot, alt: job.alt, gallery: job.gallery! }
  const key = await uploadImportFile(Buffer.from(await job.file.arrayBuffer()), job.file.name)
  return { slot: job.slot, alt: job.alt, upload: { key, name: job.file.name, type: job.file.type } }
}

// The staged bytes, read once per job and process.
const staged = new Map<string, Promise<Buffer>>()
export function stagedBytes(key: string): Promise<Buffer> {
  let bytes = staged.get(key)
  if (!bytes) {
    bytes = getImportFile(key)
    bytes.catch(() => staged.delete(key))
    staged.set(key, bytes)
  }
  return bytes
}
export const forgetStaged = (key: string) => staged.delete(key)

const IMAGE_COLS = [
  'id', 'product_id', 'image_url', 'thumbnail_url', 's3_bucket', 's3_key', 's3_thumbnail_key',
  'file_name', 'file_size', 'mime_type', 'width', 'height', 'alt_text', 'display_order', 'is_primary',
]

async function acquire(o: ImageOptions, productId: string): Promise<Acquired> {
  if (o.upload) return uploadProductImage(new File([new Uint8Array(await stagedBytes(o.upload.key))], o.upload.name, { type: o.upload.type }), productId)
  const g = o.gallery!
  const c = await copyGalleryImageToProduct(g.s3_key, g.s3_thumbnail_key, productId)
  return {
    url: c.url,
    thumbnailUrl: c.thumbnailUrl,
    s3Key: c.s3Key,
    s3ThumbnailKey: c.s3ThumbnailKey,
    fileName: g.file_name,
    fileSize: g.file_size,
    mimeType: c.mimeType ?? g.mime_type,
    width: g.width,
    height: g.height,
  }
}

/** Replaces the slot on these products (the job sends one at a time). Runs inside the caller's transaction. */
export async function applyImageOp(db: Db, o: ImageOptions, ids: string[]): Promise<OpResult> {
  const order = o.slot - 1
  const productImages: ImageSlotRow[] = []
  for (const pid of ids) {
    const old = (
      await db.query(
        `SELECT ${IMAGE_COLS.join(', ')} FROM product_images WHERE product_id = $1 AND display_order = $2 ORDER BY id LIMIT 1 FOR UPDATE`,
        [pid, order]
      )
    ).rows[0]
    if (!old) {
      const t = await getTranslations('admin.core')
      throw new Error(t('api.controls.noImageInSlot', { slot: o.slot }))
    }
    const u = await acquire(o, pid)
    await db.query(`DELETE FROM product_images WHERE id = $1`, [old.id])
    const made = await db.query(
      `INSERT INTO product_images (
         product_id, image_url, thumbnail_url, s3_bucket, s3_key, s3_thumbnail_key,
         file_name, file_size, mime_type, width, height, alt_text, display_order, is_primary
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`,
      [
        pid, u.url, u.thumbnailUrl, IMG_BUCKET, u.s3Key, u.s3ThumbnailKey, u.fileName, u.fileSize, u.mimeType, u.width, u.height,
        o.alt ?? old.alt_text, order, order === 0 ? true : old.is_primary,
      ]
    )
    await syncLegacyImagesToMedia(pid, db as any)
    // The row made here: a rollback takes out only that one.
    productImages.push({ product_id: pid, rows: [old], made: made.rows[0]?.id })
  }
  return { updated: ids.length, snapshot: { productImages }, logValue: { slot: o.slot } }
}
