import 'server-only'
import { createHash } from 'node:crypto'
import { mkdir, readFile, readdir, rename, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { after } from 'next/server'
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3'
import sharp from 'sharp'
import { staticAwsCredentials } from '@/lib/shared/aws-credentials'

// The sizes behind /pic (paths from lib/shared/image-url.ts): each width is made once from the original and kept
// twice, on this pod's disk (.next/cache, emptied by a release) and beside the original in its bucket under _pic/,
// read back through the CDN. A release or the other pod reads the size instead of making it again.

export interface Picture {
  body: Buffer
  from: 'disk' | 'store' | 'made'
}

interface Place {
  bucket: string
  key: string
  url: string
  original: string
}

const DISK_BUDGET = 128 * 1024 * 1024
const MAX_ORIGINAL = 25 * 1024 * 1024
const STORE_WAIT_MS = 1500
const ORIGINAL_WAIT_MS = 15_000
const STORE_PAUSE_MS = 10 * 60_000
// Resizing takes a libuv thread each; two leave the rest of the pool to page renders.
const SLOTS = 2
const S3_HOST = /^([a-z0-9][a-z0-9-]*)\.s3(?:[.-]([a-z0-9-]+))?\.amazonaws\.com$/i

const env = () => ({
  region: process.env.AWS_REGION || 'us-east-1',
  platform: process.env.S3_BUCKET_NAME || 'jeffi-stores-bucket',
  prefix: process.env.S3_KEY_PREFIX ? `${process.env.S3_KEY_PREFIX}/` : '',
  cdn: process.env.CLOUDFRONT_URL?.replace(/\/$/, '') ?? '',
})

const digest = (s: string) => createHash('sha256').update(s).digest('hex')

/** Where a size is kept: beside the original, in its bucket, read through the CDN when the CDN fronts that bucket. */
export function picturePlace(src: string, width: number, quality: number): Place | null {
  const { region, platform, prefix, cdn } = env()
  let u: URL
  try {
    u = new URL(src)
  } catch {
    return null
  }
  const s3 = S3_HOST.exec(u.hostname)
  const bucket = s3 ? s3[1] : cdn && u.hostname === new URL(cdn).hostname ? platform : null
  if (!bucket) return null
  const viaCdn = bucket === platform && !!cdn
  const key = `${prefix}_pic/v1/${digest(src).slice(0, 32)}/w${width}q${quality}.webp`
  const base = viaCdn ? cdn : `https://${bucket}.s3.${region}.amazonaws.com`
  // The platform bucket's own URLs are read through the CDN too: an edge near the pod answers faster than the bucket.
  const original = s3 && viaCdn ? `${cdn}${u.pathname}${u.search}` : src
  return { bucket, key, url: `${base}/${key}`, original }
}

const diskDir = () => path.join(process.cwd(), '.next', 'cache', 'pictures')

let diskBytes: Promise<number> | null = null
const diskUsed = () =>
  (diskBytes ??= (async () => {
    const dir = diskDir()
    let total = 0
    for (const name of await readdir(dir).catch(() => [] as string[])) total += (await stat(path.join(dir, name)).catch(() => null))?.size ?? 0
    return total
  })())

// Capped, since the cache volume has a size limit; past it sizes come from the bucket until the next release.
async function keepOnDisk(file: string, body: Buffer): Promise<void> {
  const used = await diskUsed()
  if (used + body.length > DISK_BUDGET) return
  diskBytes = Promise.resolve(used + body.length)
  await mkdir(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`
  await writeFile(tmp, body)
  await rename(tmp, file)
}

let s3: S3Client | null = null
const pausedUntil = new Map<string, number>()

async function keepInStore(place: Place, body: Buffer): Promise<void> {
  if ((pausedUntil.get(place.bucket) ?? 0) > Date.now()) return
  s3 ??= new S3Client({ region: env().region, credentials: staticAwsCredentials() })
  try {
    await s3.send(
      new PutObjectCommand({
        Bucket: place.bucket,
        Key: place.key,
        Body: body,
        ContentType: 'image/webp',
        CacheControl: 'public, max-age=31536000, immutable',
      })
    )
  } catch (err) {
    // A bucket this pod may not write, or S3 away: say so once and leave that bucket alone for a while.
    pausedUntil.set(place.bucket, Date.now() + STORE_PAUSE_MS)
    console.warn('[pictures] could not keep sizes in', place.bucket, (err as Error)?.name)
  }
}

function later(job: () => Promise<void>) {
  try {
    after(job)
  } catch {
    void job()
  }
}

async function readStored(url: string): Promise<Buffer | null> {
  try {
    const res = await fetch(url, { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(STORE_WAIT_MS) })
    if (!res.ok) {
      void res.body?.cancel()
      return null
    }
    const body = Buffer.from(await res.arrayBuffer())
    // Only a WebP is served from the bucket as it is: anything else there is made again from the original.
    return body.toString('latin1', 0, 4) === 'RIFF' && body.toString('latin1', 8, 12) === 'WEBP' ? body : null
  } catch {
    return null
  }
}

let busy = 0
const waiting: (() => void)[] = []
async function withSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (busy < SLOTS) busy++
  else await new Promise<void>(resolve => waiting.push(resolve))
  try {
    return await fn()
  } finally {
    const next = waiting.shift()
    if (next) next()
    else busy--
  }
}

async function make(url: string, width: number, quality: number): Promise<Buffer | null> {
  const res = await fetch(url, { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(ORIGINAL_WAIT_MS) }).catch(() => null)
  if (!res?.ok || Number(res.headers.get('content-length') ?? 0) > MAX_ORIGINAL) {
    void res?.body?.cancel()
    return null
  }
  const input = Buffer.from(await res.arrayBuffer())
  if (input.length > MAX_ORIGINAL) return null
  return withSlot(async () => {
    const img = sharp(input, { failOn: 'none', limitInputPixels: 80_000_000 })
    const { format } = await img.metadata()
    if (!format || format === 'svg') return null
    return img.rotate().resize({ width, withoutEnlargement: true }).webp({ quality }).toBuffer()
  })
}

async function readOrMake(src: string, width: number, quality: number, file: string): Promise<Picture | null> {
  const place = picturePlace(src, width, quality)
  const stored = place ? await readStored(place.url) : null
  if (stored) {
    keepOnDisk(file, stored).catch(() => {})
    return { body: stored, from: 'store' }
  }
  const body = await make(place?.original ?? src, width, quality).catch(() => null)
  if (!body) return null
  keepOnDisk(file, body).catch(() => {})
  if (place) later(() => keepInStore(place, body))
  return { body, from: 'made' }
}

const inflight = new Map<string, Promise<Picture | null>>()

/** The size of `src` at `width`: from this pod's disk, else the bucket, else made now (and kept in both). */
export async function getPicture(src: string, width: number, quality: number): Promise<Picture | null> {
  const name = `${digest(src).slice(0, 40)}-w${width}q${quality}.webp`
  let job = inflight.get(name)
  if (!job) {
    const file = path.join(diskDir(), name)
    job = readFile(file)
      .then(body => ({ body, from: 'disk' as const }), () => readOrMake(src, width, quality, file))
      .finally(() => inflight.delete(name))
    inflight.set(name, job)
  }
  return job
}
