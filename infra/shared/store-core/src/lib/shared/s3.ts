import {
  S3Client,
  PutObjectCommand,
  DeleteObjectCommand,
  CopyObjectCommand,
  HeadObjectCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  DeleteObjectsCommand,
} from '@aws-sdk/client-s3'
import { randomUUID } from 'crypto'
import sharp from 'sharp'
import type { Sharp } from 'sharp'
import { encode as encodeBlurhash } from 'blurhash'
import { getCurrentTenant } from '@/lib/tenancy/tenant-context'
import { staticAwsCredentials } from '@/lib/shared/aws-credentials'
import { sizeKeys } from '@/lib/shared/picture-keys'

const AWS_REGION = process.env.AWS_REGION || 'us-east-1'
const DEFAULT_BUCKET = process.env.S3_BUCKET_NAME || 'jeffi-stores-bucket'
const KEY_PREFIX = process.env.S3_KEY_PREFIX ? `${process.env.S3_KEY_PREFIX}/` : ''
const CLOUDFRONT_URL = process.env.CLOUDFRONT_URL?.replace(/\/$/, '') ?? ''

/**
 * The bucket for the store this request belongs to. Falls back to the header when the ALS
 * context has not been established yet (it is set lazily by the first DB query), so an upload
 * on a tenant host cannot land in the platform bucket.
 */
async function resolveBucket(): Promise<string> {
  const t = getCurrentTenant()
  if (t?.infra?.s3Bucket) return t.infra.s3Bucket
  try {
    const { headers } = await import('next/headers')
    const slug = (await headers()).get('x-tenant-slug')
    if (slug) {
      const { lookupTenantContextBySlug } = await import('@/lib/tenant-registry')
      const ctx = await lookupTenantContextBySlug(slug)
      if (ctx?.infra?.s3Bucket) return ctx.infra.s3Bucket
    }
  } catch {
    /* outside a request scope (jobs) — platform bucket is correct */
  }
  return DEFAULT_BUCKET
}

/** The S3 bucket this request's tenant writes to (tenant bucket, platform fallback).
 * Exposed for DB writes that must record the same bucket the object physically lands in. */
export async function currentBucket(): Promise<string> {
  return resolveBucket()
}

/** Hosts this store's public media is served from: the CDN, the platform bucket and its own bucket. */
export async function publicMediaHosts(): Promise<string[]> {
  const buckets = new Set([DEFAULT_BUCKET, await resolveBucket()])
  const hosts = [...buckets].flatMap(b => [`${b}.s3.${AWS_REGION}.amazonaws.com`, `${b}.s3.amazonaws.com`])
  return CLOUDFRONT_URL ? [new URL(CLOUDFRONT_URL).hostname, ...hosts] : hosts
}

// The platform CloudFront distribution only fronts the platform bucket, so a tenant object
// must be addressed directly or the URL 404s.
function publicUrl(bucket: string, fullKey: string): string {
  if (bucket === DEFAULT_BUCKET && CLOUDFRONT_URL) return `${CLOUDFRONT_URL}/${fullKey}`
  return `https://${bucket}.s3.${AWS_REGION}.amazonaws.com/${fullKey}`
}

const s3Client = new S3Client({
  region: AWS_REGION,
  credentials: staticAwsCredentials(),
})

const MAX_FILE_SIZE = 5 * 1024 * 1024
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp']

// Compact colour placeholder rendered while the full image loads. Returns null on any failure —
// callers store null and the UI falls back to its skeleton, so this can never fail an upload.
export async function computeBlurhash(buffer: Buffer): Promise<string | null> {
  try {
    const { data, info } = await sharp(buffer)
      .rotate()
      .raw()
      .ensureAlpha()
      .resize(32, 32, { fit: 'inside' })
      .toBuffer({ resolveWithObject: true })
    return encodeBlurhash(new Uint8ClampedArray(data), info.width, info.height, 4, 3)
  } catch {
    return null
  }
}

export async function getS3Url(canonicalKey: string): Promise<string> {
  const fullKey = KEY_PREFIX ? `${KEY_PREFIX}${canonicalKey}` : canonicalKey
  return publicUrl(await resolveBucket(), fullKey)
}

export function generateProductImageKeys(productId: string, fileName: string) {
  const timestamp = Date.now()
  const sanitizedName = fileName.replace(/[^a-zA-Z0-9.-]/g, '_')
  return {
    imageKey: `products/${productId}/${timestamp}-${sanitizedName}`,
    thumbnailKey: `products/${productId}/thumbnails/${timestamp}-${sanitizedName}`,
  }
}

export interface UploadResult {
  url: string
  thumbnailUrl: string
  s3Bucket: string
  s3Key: string
  s3ThumbnailKey: string
  fileName: string
  fileSize: number
  mimeType: string
  width: number
  height: number
  blurhash: string | null
}

/** A problem with the uploaded file itself (type, size, unreadable image): a 400, not a server error. */
export class UploadValidationError extends Error {}

export async function uploadProductImage(file: File, productId: string): Promise<UploadResult> {
  const BUCKET_NAME = await resolveBucket()
  if (!ALLOWED_TYPES.includes(file.type)) {
    throw new UploadValidationError(
      `Unsupported image type${file.type ? ` (${file.type})` : ''}. Upload a JPEG, PNG or WebP image.`
    )
  }
  if (file.size > MAX_FILE_SIZE) {
    throw new UploadValidationError(
      `Image is ${(file.size / 1024 / 1024).toFixed(1)} MB; the limit is 5 MB. Compress or resize it and try again.`
    )
  }

  const buffer = Buffer.from(await file.arrayBuffer())
  const metadata = await sharp(buffer)
    .rotate()
    .metadata()
    .catch(() => {
      throw new UploadValidationError('This file could not be read as an image. Re-save it as JPEG or PNG and try again.')
    })
  const { imageKey: s3Key, thumbnailKey: s3ThumbnailKey } = generateProductImageKeys(productId, file.name)
  const thumbnailBuffer = await sharp(buffer)
    .rotate()
    .resize(300, 300, { fit: 'cover' })
    .jpeg({ quality: 80 })
    .toBuffer()
  const blurhash = await computeBlurhash(buffer)

  await s3Client.send(
    new PutObjectCommand({ Bucket: BUCKET_NAME, Key: `${KEY_PREFIX}${s3Key}`, Body: buffer, ContentType: file.type })
  )
  await s3Client.send(
    new PutObjectCommand({
      Bucket: BUCKET_NAME,
      Key: `${KEY_PREFIX}${s3ThumbnailKey}`,
      Body: thumbnailBuffer,
      ContentType: 'image/jpeg',
    })
  )

  return {
    url: await getS3Url(s3Key),
    thumbnailUrl: await getS3Url(s3ThumbnailKey),
    s3Bucket: BUCKET_NAME,
    s3Key,
    s3ThumbnailKey,
    fileName: file.name,
    fileSize: file.size,
    mimeType: file.type,
    width: metadata.width || 0,
    height: metadata.height || 0,
    blurhash,
  }
}

export async function uploadInvoicePDF(
  pdfBuffer: Buffer,
  invoiceNumber: string,
  financialYear: string
): Promise<string> {
  const BUCKET_NAME = await resolveBucket()
  const safeFileName = invoiceNumber.replace(/\//g, '-')
  const s3Key = `invoices/${financialYear}/${safeFileName}.pdf`
  await s3Client.send(
    new PutObjectCommand({
      Bucket: BUCKET_NAME,
      Key: `${KEY_PREFIX}${s3Key}`,
      Body: pdfBuffer,
      ContentType: 'application/pdf',
      ContentDisposition: `inline; filename="${safeFileName}.pdf"`,
    })
  )
  return await getS3Url(s3Key)
}

// The sizes /pic kept of these pictures go with them, under each address a picture may have been shown at. One that
// can't be deleted doesn't fail the deletion of the original.
async function dropSizes(Bucket: string, canonicalKeys: string[]): Promise<void> {
  const bases = [...(Bucket === DEFAULT_BUCKET && CLOUDFRONT_URL ? [CLOUDFRONT_URL] : []), `https://${Bucket}.s3.${AWS_REGION}.amazonaws.com`, `https://${Bucket}.s3.amazonaws.com`]
  const Objects = canonicalKeys
    .filter(k => /\.(?:jpe?g|png|webp|avif)$/i.test(k))
    .flatMap(k => bases.flatMap(b => sizeKeys(`${b}/${KEY_PREFIX}${k}`)))
    .map(k => ({ Key: `${KEY_PREFIX}${k}` }))
  try {
    for (let i = 0; i < Objects.length; i += 1000) {
      await s3Client.send(new DeleteObjectsCommand({ Bucket, Delete: { Objects: Objects.slice(i, i + 1000), Quiet: true } }))
    }
  } catch (err) {
    console.warn('[pictures] could not delete the kept sizes in', Bucket, (err as Error)?.name)
  }
}

export async function deleteProductImage(s3Key: string, s3ThumbnailKey: string) {
  const BUCKET_NAME = await resolveBucket()
  await s3Client.send(new DeleteObjectCommand({ Bucket: BUCKET_NAME, Key: `${KEY_PREFIX}${s3Key}` }))
  await s3Client.send(new DeleteObjectCommand({ Bucket: BUCKET_NAME, Key: `${KEY_PREFIX}${s3ThumbnailKey}` }))
  await dropSizes(BUCKET_NAME, [s3Key, s3ThumbnailKey])
}

export async function saveProductImages(
  productId: string,
  images: {
    url: string
    thumbnailUrl: string
    s3Key: string
    s3ThumbnailKey: string
    fileName: string
    fileSize: number
    mimeType: string
    width: number
    height: number
    blurhash?: string | null
    altText?: string
    isPrimary?: boolean
  }[]
) {
  const BUCKET_NAME = await resolveBucket()
  const { query } = await import('@/lib/shared/db')
  for (let i = 0; i < images.length; i++) {
    const image = images[i]
    await query(
      `INSERT INTO product_images (product_id, image_url, thumbnail_url, s3_bucket, s3_key, s3_thumbnail_key, file_name, file_size, mime_type, width, height, blurhash, alt_text, display_order, is_primary)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
      [
        productId,
        image.url,
        image.thumbnailUrl,
        BUCKET_NAME,
        image.s3Key,
        image.s3ThumbnailKey,
        image.fileName,
        image.fileSize,
        image.mimeType,
        image.width,
        image.height,
        image.blurhash ?? null,
        image.altText || '',
        i,
        image.isPrimary || i === 0,
      ]
    )
  }
}

export interface GalleryUploadResult {
  url: string
  thumbnailUrl: string
  s3Key: string
  s3ThumbnailKey: string
  fileName: string
  fileSize: number
  /** What was stored (image/webp, image/png, or a kept animation's own type). */
  mimeType: string
  width: number
  height: number
  blurhash: string | null
}

/**
 * WebP by default. PNG for images that leave the storefront for clients that can't rely on WebP:
 * email, WhatsApp and push media, social and ad creatives, and product photos (which feed all of those).
 */
export type GalleryImageFormat = 'webp' | 'png'
export interface GalleryUploadOptions {
  format?: GalleryImageFormat
  /** A stable key without extension (`stock/pixabay-123`): the same file always lands at the same place. */
  key?: string
}

const GALLERY_MAX_EDGE = 1600
const GALLERY_ENCODERS: Record<GalleryImageFormat, { ext: string; mime: string; full: (s: Sharp) => Sharp; thumb: (s: Sharp) => Sharp }> = {
  // Both keep alpha.
  webp: { ext: 'webp', mime: 'image/webp', full: s => s.webp({ quality: 82 }), thumb: s => s.webp({ quality: 75 }) },
  png: { ext: 'png', mime: 'image/png', full: s => s.png({ compressionLevel: 8 }), thumb: s => s.png({ compressionLevel: 8 }) },
}

/** `stock/pixabay-123` → `stock/thumbnails/pixabay-123.webp`. */
export function stableThumbnailKey(key: string, ext: string): string {
  const i = key.lastIndexOf('/')
  return i < 0 ? `thumbnails/${key}.${ext}` : `${key.slice(0, i)}/thumbnails/${key.slice(i + 1)}.${ext}`
}

export async function uploadGalleryImage(
  imageBuffer: Buffer,
  fileName: string,
  opts: GalleryUploadOptions = {}
): Promise<GalleryUploadResult> {
  const enc = GALLERY_ENCODERS[opts.format ?? 'webp']
  const BUCKET_NAME = await resolveBucket()
  const timestamp = Date.now()
  const baseName = fileName.replace(/[^a-zA-Z0-9.-]/g, '_').replace(/\.[^.]+$/, '')
  const stable = opts.key?.replace(/[^a-zA-Z0-9/_-]/g, '_').replace(/^\/+|\/+$/g, '')
  const s3Key = stable ? `${stable}.${enc.ext}` : `gallery/${timestamp}-${baseName}.${enc.ext}`
  const s3ThumbnailKey = stable ? stableThumbnailKey(stable, enc.ext) : `gallery/thumbnails/${timestamp}-${baseName}.${enc.ext}`

  const { data: body, info } = await enc
    .full(sharp(imageBuffer).rotate().resize(GALLERY_MAX_EDGE, GALLERY_MAX_EDGE, { fit: 'inside', withoutEnlargement: true }))
    .toBuffer({ resolveWithObject: true })
  const thumbnailBuffer = await enc.thumb(sharp(imageBuffer).rotate().resize(300, 300, { fit: 'cover' })).toBuffer()
  const blurhash = await computeBlurhash(imageBuffer)

  await s3Client.send(
    new PutObjectCommand({
      Bucket: BUCKET_NAME,
      Key: `${KEY_PREFIX}${s3Key}`,
      Body: body,
      ContentType: enc.mime,
    })
  )
  await s3Client.send(
    new PutObjectCommand({
      Bucket: BUCKET_NAME,
      Key: `${KEY_PREFIX}${s3ThumbnailKey}`,
      Body: thumbnailBuffer,
      ContentType: enc.mime,
    })
  )

  return {
    url: await getS3Url(s3Key),
    thumbnailUrl: await getS3Url(s3ThumbnailKey),
    s3Key,
    s3ThumbnailKey,
    fileName: `${baseName}.${enc.ext}`,
    fileSize: body.length,
    mimeType: enc.mime,
    width: info.width || 0,
    height: info.height || 0,
    blurhash,
  }
}

export interface GalleryMediaResult extends GalleryUploadResult {
  animated: boolean
}

const ANIMATED_FORMATS: Record<string, { mime: string; ext: string }> = {
  gif: { mime: 'image/gif', ext: 'gif' },
  webp: { mime: 'image/webp', ext: 'webp' },
}

/**
 * Gallery upload that keeps animation: an animated GIF or WebP is stored byte-for-byte (a re-encode
 * would keep only the first frame) with a first-frame thumbnail and blurhash. Anything else takes
 * the uploadGalleryImage path. `mime` is a hint; sharp decides.
 */
export async function uploadGalleryMedia(
  buffer: Buffer,
  fileName: string,
  mime: string,
  opts: GalleryUploadOptions = {}
): Promise<GalleryMediaResult> {
  const maybeAnimated = !mime || mime === 'image/gif' || mime === 'image/webp' || mime === 'application/octet-stream'
  const meta = maybeAnimated ? await sharp(buffer, { animated: true }).metadata().catch(() => null) : null
  const fmt = meta?.format ? ANIMATED_FORMATS[meta.format] : undefined
  if (!meta || !fmt || (meta.pages ?? 1) <= 1) {
    return { ...(await uploadGalleryImage(buffer, fileName, opts)), animated: false }
  }

  const enc = GALLERY_ENCODERS[opts.format ?? 'webp']
  const BUCKET_NAME = await resolveBucket()
  const timestamp = Date.now()
  const baseName = fileName.replace(/[^a-zA-Z0-9.-]/g, '_').replace(/\.[^.]+$/, '')
  const s3Key = `gallery/${timestamp}-${baseName}.${fmt.ext}`
  const s3ThumbnailKey = `gallery/thumbnails/${timestamp}-${baseName}.${enc.ext}`
  // Without { animated: true } sharp reads only the first frame.
  const thumbnailBuffer = await enc.thumb(sharp(buffer).resize(300, 300, { fit: 'cover' })).toBuffer()
  const blurhash = await computeBlurhash(buffer)

  await s3Client.send(new PutObjectCommand({ Bucket: BUCKET_NAME, Key: `${KEY_PREFIX}${s3Key}`, Body: buffer, ContentType: fmt.mime }))
  await s3Client.send(
    new PutObjectCommand({ Bucket: BUCKET_NAME, Key: `${KEY_PREFIX}${s3ThumbnailKey}`, Body: thumbnailBuffer, ContentType: enc.mime })
  )

  return {
    url: await getS3Url(s3Key),
    thumbnailUrl: await getS3Url(s3ThumbnailKey),
    s3Key,
    s3ThumbnailKey,
    fileName: `${baseName}.${fmt.ext}`,
    fileSize: buffer.length,
    width: meta.width || 0,
    // Animated metadata stacks the frames: height is per page.
    height: meta.pageHeight || meta.height || 0,
    blurhash,
    mimeType: fmt.mime,
    animated: true,
  }
}

export const GALLERY_VIDEO_MAX_BYTES = 50 * 1024 * 1024
export const GALLERY_VIDEO_TYPES = { 'video/mp4': 'mp4', 'video/webm': 'webm' } as const
export type GalleryVideoMime = keyof typeof GALLERY_VIDEO_TYPES
export const GALLERY_VIDEO_KEY_RE = /^media\/video\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(mp4|webm)$/

// Presigning with the default client signs a CRC32 of the empty body into the URL, which fails the
// real upload; checksums only when an operation requires them.
let presignClient: S3Client | null = null

/**
 * A presigned PUT for a gallery video, so the browser sends the bytes straight to S3. The content
 * type and length are signed in, so the PUT must match what was declared.
 */
export async function presignGalleryVideoUpload(
  mime: GalleryVideoMime,
  bytes: number,
  ttlSeconds = 10 * 60
): Promise<{ uploadUrl: string; key: string; url: string; expiresIn: number }> {
  const { getSignedUrl } = await import('@aws-sdk/s3-request-presigner')
  presignClient ??= new S3Client({
    region: AWS_REGION,
    credentials: staticAwsCredentials(),
    requestChecksumCalculation: 'WHEN_REQUIRED',
  })
  const key = `media/video/${randomUUID()}.${GALLERY_VIDEO_TYPES[mime]}`
  const uploadUrl = await getSignedUrl(
    presignClient,
    new PutObjectCommand({ Bucket: await resolveBucket(), Key: `${KEY_PREFIX}${key}`, ContentType: mime, ContentLength: bytes }),
    // The presigner leaves content-type unsigned unless asked.
    { expiresIn: ttlSeconds, signableHeaders: new Set(['content-type']) }
  )
  return { uploadUrl, key, url: await getS3Url(key), expiresIn: ttlSeconds }
}

/** Size, content type and leading bytes of an uploaded object; null when it is not there. */
export async function inspectObject(
  canonicalKey: string,
  headBytes = 64
): Promise<{ size: number; contentType: string | null; head: Buffer } | null> {
  const Bucket = await resolveBucket()
  const Key = `${KEY_PREFIX}${canonicalKey}`
  try {
    const meta = await s3Client.send(new HeadObjectCommand({ Bucket, Key }))
    const size = meta.ContentLength ?? 0
    let head = Buffer.alloc(0)
    if (size > 0) {
      const res = await s3Client.send(new GetObjectCommand({ Bucket, Key, Range: `bytes=0-${headBytes - 1}` }))
      head = Buffer.from((await res.Body?.transformToByteArray()) ?? [])
    }
    return { size, contentType: meta.ContentType ?? null, head }
  } catch {
    return null
  }
}

// Resolve where a gallery object physically lives on S3. Objects predating the
// S3_KEY_PREFIX convention sit at the bare key; newer ones under `${KEY_PREFIX}`.
// Try the prefixed path first, then the bare path. Returns the CopySource-ready
// key (relative to the bucket), or null if the object exists at neither.
async function resolveSourceKey(canonicalKey: string): Promise<string | null> {
  const BUCKET_NAME = await resolveBucket()
  const prefixed = `${KEY_PREFIX}${canonicalKey}`
  try {
    await s3Client.send(new HeadObjectCommand({ Bucket: BUCKET_NAME, Key: prefixed }))
    return prefixed
  } catch {}
  if (KEY_PREFIX) {
    try {
      await s3Client.send(new HeadObjectCommand({ Bucket: BUCKET_NAME, Key: canonicalKey }))
      return canonicalKey
    } catch {}
  }
  return null
}

// Product photos also feed WhatsApp headers, emails, social posts and PDFs, which can't rely on WebP,
// so a WebP gallery object becomes a PNG on the way in; anything else is copied as-is.
const WEBP_KEY = /\.webp$/i
const productKey = (key: string) => key.replace(WEBP_KEY, '.png')

async function copyForProduct(bucket: string, srcKey: string, destKey: string): Promise<void> {
  if (!WEBP_KEY.test(srcKey)) {
    await s3Client.send(new CopyObjectCommand({ Bucket: bucket, CopySource: `${bucket}/${srcKey}`, Key: `${KEY_PREFIX}${destKey}` }))
    return
  }
  const res = await s3Client.send(new GetObjectCommand({ Bucket: bucket, Key: srcKey }))
  const png = await sharp(Buffer.from(await res.Body!.transformToByteArray())).png({ compressionLevel: 8 }).toBuffer()
  await s3Client.send(new PutObjectCommand({ Bucket: bucket, Key: `${KEY_PREFIX}${destKey}`, Body: png, ContentType: 'image/png' }))
}

export async function copyGalleryImageToProduct(
  galleryS3Key: string,
  galleryS3ThumbnailKey: string,
  productId: string
): Promise<{
  s3Bucket: string
  s3Key: string
  s3ThumbnailKey: string
  url: string
  thumbnailUrl: string
  /** image/png when a WebP source was re-encoded; null when the gallery's own type still holds. */
  mimeType: string | null
}> {
  const BUCKET_NAME = await resolveBucket()
  const fileName = galleryS3Key.replace(/^gallery\//, '')
  const thumbFileName = galleryS3ThumbnailKey.replace(/^gallery\/thumbnails\//, '')

  const s3Key = productKey(`products/${productId}/${fileName}`)
  const s3ThumbnailKey = productKey(`products/${productId}/thumbnails/${thumbFileName}`)
  const mimeType = WEBP_KEY.test(galleryS3Key) ? 'image/png' : null

  // Resolve the real source location. If the gallery object doesn't exist, THROW —
  // never fall back to the gallery key, or the product row would point at gallery/…
  // (the exact bug that left products sharing gallery objects). Callers must handle
  // the throw (skip that image / surface an error) rather than store a bad path.
  const srcKey = await resolveSourceKey(galleryS3Key)
  if (!srcKey) {
    throw new Error(
      `Gallery source image not found on S3: ${galleryS3Key} (checked ${KEY_PREFIX}${galleryS3Key} and bare). Cannot copy to product ${productId}.`
    )
  }

  await copyForProduct(BUCKET_NAME, srcKey, s3Key)

  // Thumbnail is best-effort: if the gallery thumb is missing, reuse the full image
  // as the product thumbnail (still a product-owned key, never a gallery key).
  const srcThumbKey = await resolveSourceKey(galleryS3ThumbnailKey)
  if (srcThumbKey) {
    await copyForProduct(BUCKET_NAME, srcThumbKey, s3ThumbnailKey)
    return {
      s3Bucket: BUCKET_NAME,
      s3Key,
      s3ThumbnailKey,
      url: await getS3Url(s3Key),
      thumbnailUrl: await getS3Url(s3ThumbnailKey),
      mimeType,
    }
  }
  return {
    s3Bucket: BUCKET_NAME,
    s3Key,
    s3ThumbnailKey: s3Key,
    url: await getS3Url(s3Key),
    thumbnailUrl: await getS3Url(s3Key),
    mimeType,
  }
}

export async function uploadVariantImage(file: File, variantId: string): Promise<UploadResult> {
  const BUCKET_NAME = await resolveBucket()
  if (!ALLOWED_TYPES.includes(file.type)) {
    throw new Error('Invalid file type. Only JPEG, PNG, and WebP are allowed.')
  }
  if (file.size > MAX_FILE_SIZE) {
    throw new Error('File size exceeds 5MB limit.')
  }
  const buffer = Buffer.from(await file.arrayBuffer())
  const metadata = await sharp(buffer).rotate().metadata()
  const timestamp = Date.now()
  const sanitizedName = file.name.replace(/[^a-zA-Z0-9.-]/g, '_')
  const s3Key = `products/variants/${variantId}/${timestamp}-${sanitizedName}`
  const s3ThumbnailKey = `products/variants/${variantId}/thumbnails/${timestamp}-${sanitizedName}`
  const thumbnailBuffer = await sharp(buffer)
    .rotate()
    .resize(300, 300, { fit: 'cover' })
    .jpeg({ quality: 80 })
    .toBuffer()
  const blurhash = await computeBlurhash(buffer)
  await s3Client.send(
    new PutObjectCommand({ Bucket: BUCKET_NAME, Key: `${KEY_PREFIX}${s3Key}`, Body: buffer, ContentType: file.type })
  )
  await s3Client.send(
    new PutObjectCommand({
      Bucket: BUCKET_NAME,
      Key: `${KEY_PREFIX}${s3ThumbnailKey}`,
      Body: thumbnailBuffer,
      ContentType: 'image/jpeg',
    })
  )
  return {
    url: await getS3Url(s3Key),
    thumbnailUrl: await getS3Url(s3ThumbnailKey),
    s3Bucket: BUCKET_NAME,
    s3Key,
    s3ThumbnailKey,
    fileName: file.name,
    fileSize: file.size,
    mimeType: file.type,
    width: metadata.width || 0,
    height: metadata.height || 0,
    blurhash,
  }
}

export async function uploadReviewImage(file: File, reviewId: string): Promise<{ url: string; thumbnailUrl: string }> {
  const BUCKET_NAME = await resolveBucket()
  if (!ALLOWED_TYPES.includes(file.type)) {
    throw new Error('Invalid file type. Only JPEG, PNG, and WebP are allowed.')
  }
  if (file.size > MAX_FILE_SIZE) {
    throw new Error('File size exceeds 5MB limit.')
  }
  const timestamp = Date.now()
  const sanitizedName = file.name.replace(/[^a-zA-Z0-9.-]/g, '_')
  const s3Key = `reviews/${reviewId}/${timestamp}-${sanitizedName}`
  const s3ThumbnailKey = `reviews/${reviewId}/thumbnails/${timestamp}-${sanitizedName}`
  const buffer = Buffer.from(await file.arrayBuffer())
  const resized = await sharp(buffer)
    .rotate()
    .resize(1200, 1200, { fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 85 })
    .toBuffer()
  const thumbnail = await sharp(buffer).rotate().resize(300, 300, { fit: 'cover' }).jpeg({ quality: 80 }).toBuffer()
  await s3Client.send(
    new PutObjectCommand({
      Bucket: BUCKET_NAME,
      Key: `${KEY_PREFIX}${s3Key}`,
      Body: resized,
      ContentType: 'image/jpeg',
    })
  )
  await s3Client.send(
    new PutObjectCommand({
      Bucket: BUCKET_NAME,
      Key: `${KEY_PREFIX}${s3ThumbnailKey}`,
      Body: thumbnail,
      ContentType: 'image/jpeg',
    })
  )
  return { url: await getS3Url(s3Key), thumbnailUrl: await getS3Url(s3ThumbnailKey) }
}

export async function uploadAvatarImage(buffer: Buffer, userId: string): Promise<{ url: string; s3Key: string }> {
  const BUCKET_NAME = await resolveBucket()
  const s3Key = `avatars/${userId}.jpg`
  const resized = await sharp(buffer).rotate().resize(256, 256, { fit: 'cover' }).jpeg({ quality: 85 }).toBuffer()
  await s3Client.send(
    new PutObjectCommand({
      Bucket: BUCKET_NAME,
      Key: `${KEY_PREFIX}${s3Key}`,
      Body: resized,
      ContentType: 'image/jpeg',
    })
  )
  return { url: await getS3Url(s3Key), s3Key }
}

// Store logo. Preserves transparency (PNG), fits within a wide bounding box so
// horizontal wordmark logos aren't cropped. Cache-busted via a version query param
// on the returned URL so replacing the logo takes effect immediately.
export async function uploadStoreLogo(buffer: Buffer): Promise<{ url: string; s3Key: string }> {
  const BUCKET_NAME = await resolveBucket()
  const s3Key = `branding/store-logo.png`
  const resized = await sharp(buffer)
    .rotate()
    .resize(600, 200, { fit: 'inside', withoutEnlargement: true })
    .png({ quality: 90 })
    .toBuffer()
  await s3Client.send(
    new PutObjectCommand({
      Bucket: BUCKET_NAME,
      Key: `${KEY_PREFIX}${s3Key}`,
      Body: resized,
      ContentType: 'image/png',
      CacheControl: 'public, max-age=60',
    })
  )
  return { url: `${await getS3Url(s3Key)}?v=${Date.now()}`, s3Key }
}

// Per-owner branding asset (logo/seal) captured during onboarding — distinct from the global
// platform store-logo above. Publicly readable (storefront + legal-doc + social use). Key is
// owner-scoped so each tenant owner has their own.
export async function uploadBrandingImage(
  buffer: Buffer,
  ownerId: string,
  kind: 'logo' | 'seal'
): Promise<{ url: string; s3Key: string }> {
  const BUCKET_NAME = await resolveBucket()
  const s3Key = `branding/${ownerId}/${kind}.png`
  const resized = await sharp(buffer)
    .rotate()
    .resize(600, 600, { fit: 'inside', withoutEnlargement: true })
    .png({ quality: 90 })
    .toBuffer()
  await s3Client.send(
    new PutObjectCommand({
      Bucket: BUCKET_NAME,
      Key: `${KEY_PREFIX}${s3Key}`,
      Body: resized,
      ContentType: 'image/png',
      CacheControl: 'public, max-age=60',
    })
  )
  return { url: `${await getS3Url(s3Key)}?v=${Date.now()}`, s3Key }
}

export async function deleteGalleryImage(s3Key: string, s3ThumbnailKey: string) {
  const BUCKET_NAME = await resolveBucket()
  await s3Client.send(new DeleteObjectCommand({ Bucket: BUCKET_NAME, Key: `${KEY_PREFIX}${s3Key}` }))
  if (s3ThumbnailKey) {
    await s3Client.send(new DeleteObjectCommand({ Bucket: BUCKET_NAME, Key: `${KEY_PREFIX}${s3ThumbnailKey}` }))
  }
  await dropSizes(BUCKET_NAME, [s3Key, s3ThumbnailKey])
}

// Fetch a remote image URL into a Buffer. Some merchant/CDN sources present broken TLS
// chains, so verification is briefly disabled and always restored. Shared by the gallery
// upload route and the bulk product importer (image-URL cell -> S3).
export const GALLERY_MAX_BYTES = 20 * 1024 * 1024

/** An image from a link someone pasted (public hosts only, size-capped). */
export async function fetchRemoteImage(url: string): Promise<Buffer> {
  const { fetchPublic } = await import('./safe-fetch')
  return (await fetchPublic(url, GALLERY_MAX_BYTES)).bytes
}

// Stage a raw bulk-import workbook so the background worker can read it out-of-request.
// Lands in the tenant's own bucket (resolveBucket) under imports/. Returns the canonical
// key stored on the import_jobs row.
export async function uploadImportFile(buffer: Buffer, fileName: string): Promise<string> {
  const BUCKET_NAME = await resolveBucket()
  const safe = fileName.replace(/[^a-zA-Z0-9.-]/g, '_')
  const key = `imports/${Date.now()}-${safe}`
  await s3Client.send(
    new PutObjectCommand({
      Bucket: BUCKET_NAME,
      Key: `${KEY_PREFIX}${key}`,
      Body: buffer,
      ContentType: 'application/octet-stream',
    })
  )
  return key
}

export async function getImportFile(key: string): Promise<Buffer> {
  const BUCKET_NAME = await resolveBucket()
  const res = await s3Client.send(new GetObjectCommand({ Bucket: BUCKET_NAME, Key: `${KEY_PREFIX}${key}` }))
  const bytes = await res.Body!.transformToByteArray()
  return Buffer.from(bytes)
}

/** Raw object put for non-product assets (customer note photos / voice memos). Returns the canonical key. */
export async function putObjectBuffer(canonicalKey: string, body: Buffer, contentType: string): Promise<string> {
  const BUCKET_NAME = await resolveBucket()
  await s3Client.send(
    new PutObjectCommand({
      Bucket: BUCKET_NAME,
      Key: `${KEY_PREFIX}${canonicalKey}`,
      Body: body,
      ContentType: contentType,
    })
  )
  return canonicalKey
}

export async function deleteObjectKey(canonicalKey: string): Promise<void> {
  const BUCKET_NAME = await resolveBucket()
  await s3Client.send(new DeleteObjectCommand({ Bucket: BUCKET_NAME, Key: `${KEY_PREFIX}${canonicalKey}` }))
  await dropSizes(BUCKET_NAME, [canonicalKey])
}

/** Deletes every object under a canonical prefix (e.g. `reviews/<id>/`). Returns how many were removed. */
export async function deleteObjectsUnder(canonicalPrefix: string): Promise<number> {
  const Bucket = await resolveBucket()
  let deleted = 0
  let ContinuationToken: string | undefined
  do {
    const page = await s3Client.send(
      new ListObjectsV2Command({ Bucket, Prefix: `${KEY_PREFIX}${canonicalPrefix}`, ContinuationToken })
    )
    const keys = (page.Contents || []).map(o => o.Key).filter((k): k is string => !!k)
    if (keys.length) {
      await s3Client.send(new DeleteObjectsCommand({ Bucket, Delete: { Objects: keys.map(Key => ({ Key })), Quiet: true } }))
      await dropSizes(Bucket, keys.map(k => k.slice(KEY_PREFIX.length)))
      deleted += keys.length
    }
    ContinuationToken = page.IsTruncated ? page.NextContinuationToken : undefined
  } while (ContinuationToken)
  return deleted
}

// Product media files the browser uploads straight to S3 (documents, audio, 3D models).
export const PRODUCT_MEDIA_TYPES: Record<string, string> = {
  'application/pdf': 'pdf',
  'audio/mpeg': 'mp3',
  'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/ogg': 'ogg',
  'model/gltf-binary': 'glb',
  'model/vnd.usdz+zip': 'usdz',
}
export const PRODUCT_MEDIA_KEY_RE =
  /^products\/[0-9a-f-]{36}\/media\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|mp3|m4a|ogg|glb|usdz)$/

/** A presigned PUT under products/<id>/media/; type and length are signed in, as for gallery videos. */
export async function presignProductMediaUpload(
  productId: string,
  mime: string,
  bytes: number,
  ttlSeconds = 10 * 60
): Promise<{ uploadUrl: string; key: string; url: string; expiresIn: number }> {
  const ext = PRODUCT_MEDIA_TYPES[mime]
  if (!ext) throw new UploadValidationError('Unsupported file type')
  const { getSignedUrl } = await import('@aws-sdk/s3-request-presigner')
  presignClient ??= new S3Client({
    region: AWS_REGION,
    credentials: staticAwsCredentials(),
    requestChecksumCalculation: 'WHEN_REQUIRED',
  })
  const key = `products/${productId}/media/${randomUUID()}.${ext}`
  const uploadUrl = await getSignedUrl(
    presignClient,
    new PutObjectCommand({ Bucket: await resolveBucket(), Key: `${KEY_PREFIX}${key}`, ContentType: mime, ContentLength: bytes }),
    { expiresIn: ttlSeconds, signableHeaders: new Set(['content-type']) }
  )
  return { uploadUrl, key, url: await getS3Url(key), expiresIn: ttlSeconds }
}

/** A short-lived GET URL for a platform-bucket object, by its full key as stored (prefix included), e.g. a call recording. */
export async function presignPlatformObjectGet(fullKey: string, ttlSeconds = 15 * 60): Promise<string> {
  const { getSignedUrl } = await import('@aws-sdk/s3-request-presigner')
  presignClient ??= new S3Client({
    region: AWS_REGION,
    credentials: staticAwsCredentials(),
    requestChecksumCalculation: 'WHEN_REQUIRED',
  })
  return getSignedUrl(presignClient, new GetObjectCommand({ Bucket: DEFAULT_BUCKET, Key: fullKey }), { expiresIn: ttlSeconds })
}

/** Deletes a platform-bucket object by its full key as stored (prefix included), e.g. a call recording. */
export async function deletePlatformObject(fullKey: string): Promise<void> {
  await s3Client.send(new DeleteObjectCommand({ Bucket: DEFAULT_BUCKET, Key: fullKey }))
}

async function presignGet(bucket: string, fullKey: string, ttlSeconds: number, opts?: { disposition?: string }): Promise<string> {
  const { getSignedUrl } = await import('@aws-sdk/s3-request-presigner')
  presignClient ??= new S3Client({
    region: AWS_REGION,
    credentials: staticAwsCredentials(),
    requestChecksumCalculation: 'WHEN_REQUIRED',
  })
  return getSignedUrl(presignClient, new GetObjectCommand({ Bucket: bucket, Key: fullKey, ...(opts?.disposition ? { ResponseContentDisposition: opts.disposition } : {}) }), { expiresIn: ttlSeconds })
}

/** A short-lived GET URL for a canonical key (prefix added) in this request's bucket: for objects the bucket policy keeps private. */
export async function presignObjectGet(canonicalKey: string, ttlSeconds = 3600, opts?: { disposition?: string }): Promise<string> {
  return presignGet(await resolveBucket(), `${KEY_PREFIX}${canonicalKey}`, ttlSeconds, opts)
}

/** Presigns a stored public URL (CloudFront or bucket host); any other URL comes back unchanged. `disposition` names the download. */
export async function presignStoredUrl<T extends string | null | undefined>(url: T, ttlSeconds = 3600, opts?: { disposition?: string }): Promise<T> {
  if (!url) return url
  try {
    const u = new URL(url)
    const key = decodeURIComponent(u.pathname.replace(/^\//, ''))
    if (!key) return url
    if (CLOUDFRONT_URL && u.host === new URL(CLOUDFRONT_URL).host) return (await presignGet(DEFAULT_BUCKET, key, ttlSeconds, opts)) as T
    const m = u.host.match(/^(.+)\.s3[.-][a-z0-9-]+\.amazonaws\.com$/)
    if (m) return (await presignGet(m[1], key, ttlSeconds, opts)) as T
  } catch {
    /* not a URL */
  }
  return url
}
