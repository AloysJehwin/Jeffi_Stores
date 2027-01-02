import { S3Client, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3'
import { randomUUID } from 'node:crypto'
import { currentTenant } from './context'
import { controlPlanePool } from './pools'

/** Thrown when a tenant's S3 writes would push them past spec.storage.s3Gb. */
export class StorageCapExceededError extends Error {
  readonly code = 'STORAGE_CAP_EXCEEDED'
  constructor(public readonly usedBytes: number, public readonly capGb: number) {
    super(`S3 storage cap of ${capGb} GB reached`)
  }
}

/** The last-known S3 bytes for a tenant (nightly scan populates this). 0 when unknown. */
export async function getTenantS3UsageBytes(tenantId: string): Promise<number> {
  const r = await controlPlanePool().query<{ s3_usage_bytes: string | null }>(
    `SELECT s3_usage_bytes FROM tenant_infra WHERE tenant_id = $1`,
    [tenantId]
  )
  return Number(r.rows[0]?.s3_usage_bytes ?? 0)
}

/** True when the tenant's current compute spec has an s3 cap and the last-known usage is over it.
 *  Returns false when the tenant has no spec yet (grandfathered) or has no s3Gb set. */
export async function isS3CapExceeded(tenantId: string): Promise<boolean> {
  const r = await controlPlanePool().query<{ desired: any; usage: string | null }>(
    `SELECT c.desired AS desired, i.s3_usage_bytes AS usage
       FROM tenant_compute c LEFT JOIN tenant_infra i ON i.tenant_id = c.tenant_id
      WHERE c.tenant_id = $1`,
    [tenantId]
  )
  const row = r.rows[0]
  const capGb = row?.desired?.storage?.s3Gb
  if (!capGb || typeof capGb !== 'number') return false
  return Number(row?.usage ?? 0) >= capGb * 1024 * 1024 * 1024
}

async function guardCap(): Promise<void> {
  const t = currentTenant()
  if (!t) return
  if (await isS3CapExceeded(t.tenantId)) {
    throw new StorageCapExceededError(await getTenantS3UsageBytes(t.tenantId), 0)
  }
}

const REGION = process.env.AWS_REGION || 'us-east-1'
const DEFAULT_BUCKET = process.env.S3_BUCKET_NAME || 'jeffi-stores-bucket'
const KEY_PREFIX = process.env.S3_KEY_PREFIX ? `${process.env.S3_KEY_PREFIX}/` : ''
const CLOUDFRONT_URL = process.env.CLOUDFRONT_URL?.replace(/\/$/, '') ?? ''

let client: S3Client | null = null
const s3 = () =>
  (client ??= new S3Client({
    region: REGION,
    ...(process.env.AWS_ACCESS_KEY_ID ? { credentials: { accessKeyId: process.env.AWS_ACCESS_KEY_ID, secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || '' } } : {}),
  }))

export function currentBucket(): string {
  return currentTenant()?.infra?.s3Bucket || DEFAULT_BUCKET
}

export function publicUrl(bucket: string, fullKey: string): string {
  if (bucket === DEFAULT_BUCKET && CLOUDFRONT_URL) return `${CLOUDFRONT_URL}/${fullKey}`
  return `https://${bucket}.s3.${REGION}.amazonaws.com/${fullKey}`
}

export function getS3Url(key: string): string {
  return publicUrl(currentBucket(), `${KEY_PREFIX}${key}`)
}

// Lazy: only document-service ships the presigner; messaging, mobile and public-api load this module too.
async function presignGet(bucket: string, fullKey: string, ttlSeconds: number, disposition?: string): Promise<string> {
  const { getSignedUrl } = await import('@aws-sdk/s3-request-presigner')
  return getSignedUrl(s3(), new GetObjectCommand({ Bucket: bucket, Key: fullKey, ...(disposition ? { ResponseContentDisposition: disposition } : {}) }), { expiresIn: ttlSeconds })
}

/** A short-lived GET URL for a canonical key (prefix added) in the current bucket: for objects the bucket policy keeps private. */
export function presignObjectGet(key: string, ttlSeconds = 3600): Promise<string> {
  return presignGet(currentBucket(), `${KEY_PREFIX}${key}`, ttlSeconds)
}

/** Presigns a stored public URL (CloudFront or bucket host); any other URL comes back unchanged. `disposition` names the download. */
export async function presignStoredUrl<T extends string | null | undefined>(url: T, ttlSeconds = 3600, disposition?: string): Promise<T> {
  if (!url) return url
  try {
    const u = new URL(url)
    const key = decodeURIComponent(u.pathname.replace(/^\//, ''))
    if (!key) return url
    if (CLOUDFRONT_URL && u.host === new URL(CLOUDFRONT_URL).host) return (await presignGet(DEFAULT_BUCKET, key, ttlSeconds, disposition)) as T
    const m = u.host.match(/^(.+)\.s3[.-][a-z0-9-]+\.amazonaws\.com$/)
    if (m) return (await presignGet(m[1], key, ttlSeconds, disposition)) as T
  } catch {
    /* not a URL */
  }
  return url
}

export async function uploadInvoicePDF(pdf: Buffer, invoiceNumber: string, financialYear: string): Promise<string> {
  await guardCap()
  const safe = invoiceNumber.replace(/\//g, '-')
  const key = `invoices/${financialYear}/${safe}.pdf`
  await s3().send(
    new PutObjectCommand({
      Bucket: currentBucket(),
      Key: `${KEY_PREFIX}${key}`,
      Body: pdf,
      ContentType: 'application/pdf',
      ContentDisposition: `inline; filename="${safe}.pdf"`,
    })
  )
  return getS3Url(key)
}

const EXT_BY_MIME: Record<string, string> = {
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/jpg': 'jpg',
  'image/gif': 'gif', 'image/webp': 'webp', 'image/svg+xml': 'svg',
  'video/mp4': 'mp4', 'application/pdf': 'pdf',
}

// The flagship CDN in front of the default bucket; approved WhatsApp header prefixes point at it.
export const MEDIA_CDN_URL = (process.env.MEDIA_CDN_URL || CLOUDFRONT_URL || 'https://dm9rri2wgl1e.cloudfront.net').replace(/\/$/, '')

/** Puts the file in the CDN's bucket under `base` (a URL on MEDIA_CDN_URL) and returns its CDN link, whatever
 *  the tenant's own bucket or this pod's CLOUDFRONT_URL is. */
export async function uploadCdnAsset(buf: Buffer, mime: string, base = `${MEDIA_CDN_URL}/`): Promise<{ key: string; url: string }> {
  await guardCap()
  const u = new URL(base)
  if (u.origin !== new URL(MEDIA_CDN_URL).origin) throw new Error(`${u.origin} is not our media CDN`)
  const dir = u.pathname.replace(/^\//, '') || KEY_PREFIX
  const key = `${dir}template-assets/media/${randomUUID()}.${EXT_BY_MIME[mime] || 'bin'}`
  await s3().send(new PutObjectCommand({ Bucket: DEFAULT_BUCKET, Key: key, Body: buf, ContentType: mime, CacheControl: 'public, max-age=31536000, immutable' }))
  return { key, url: `${u.origin}/${key}` }
}

export async function uploadTemplateAsset(
  buf: Buffer, templateId: string | null, mime: string
): Promise<{ key: string; url: string }> {
  await guardCap()
  const ext = EXT_BY_MIME[mime] || 'bin'
  const key = `template-assets/${templateId ?? 'library'}/${randomUUID()}.${ext}`
  await s3().send(new PutObjectCommand({
    Bucket: currentBucket(),
    Key: `${KEY_PREFIX}${key}`,
    Body: buf,
    ContentType: mime,
    CacheControl: 'public, max-age=31536000, immutable',
  }))
  return { key, url: getS3Url(key) }
}
