import 'server-only'
import { createHash } from 'node:crypto'
import { mkdir, readFile, readdir, rename, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { after } from 'next/server'
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3'
import sharp from 'sharp'
import { staticAwsCredentials } from '@/lib/shared/aws-credentials'

// The sizes behind /pic (paths from lib/shared/image-url.ts): each width is made once from the original and kept on
// this pod's disk (.next/cache, emptied by a release) and, in the platform's bucket or the asking store's own, beside
// the original under _pic/, read back through the CDN. A release or the other pod reads the size instead of making it.

export interface Picture {
  body: Buffer
  from: 'disk' | 'store' | 'made'
}

/** Too many sizes wait to be made: the browser shows the original instead. */
export const BUSY = 'busy'

interface Kept {
  bucket: string
  key: string
  url: string
}

interface Place {
  original: string
  keep: Kept | null
}

const DISK_BUDGET = 128 * 1024 * 1024
const MAX_ORIGINAL = 25 * 1024 * 1024
const STORE_WAIT_MS = 1500
const ORIGINAL_WAIT_MS = 15_000
const STORE_PAUSE_MS = 10 * 60_000
// Originals in hand at once (up to 25 MB each), loading and resizing; past 100 waiting /pic says BUSY.
const HANDS = 6
const MAX_WAITING = 100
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

/**
 * Where the original is read, and where a size is kept besides the disk: beside the original, read through the CDN
 * when the CDN fronts that bucket. Kept only in the platform's bucket and `ownBucket` (the asking store's), and not for
 * ?v= originals, whose versions have no end; the rest stay on the disk.
 */
export function picturePlace(src: string, width: number, quality: number, ownBucket?: string | null): Place | null {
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
  // The platform bucket's own URLs are read through the CDN too: an edge near the pod answers faster than the bucket.
  const original = s3 && viaCdn ? `${cdn}${u.pathname}${u.search}` : src
  if ((bucket !== platform && bucket !== ownBucket) || u.search) return { original, keep: null }
  const key = `${prefix}_pic/v1/${digest(src).slice(0, 32)}/w${width}q${quality}.webp`
  const base = viaCdn ? cdn : `https://${bucket}.s3.${region}.amazonaws.com`
  return { original, keep: { bucket, key, url: `${base}/${key}` } }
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

async function keepInStore(place: Kept, body: Buffer): Promise<void> {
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

// `n` at a time, in order; past `maxWaiting` in line, BUSY at once.
function places(n: number, maxWaiting = Infinity) {
  let used = 0
  const line: (() => void)[] = []
  return async <T>(fn: () => Promise<T>): Promise<T | typeof BUSY> => {
    if (used < n) used++
    else if (line.length >= maxWaiting) return BUSY
    else await new Promise<void>(resolve => line.push(resolve))
    try {
      return await fn()
    } finally {
      const next = line.shift()
      if (next) next()
      else used--
    }
  }
}
const inHand = places(HANDS, MAX_WAITING)
const resizing = places(SLOTS)

function make(url: string, width: number, quality: number): Promise<Buffer | null | typeof BUSY> {
  return inHand(async () => {
    const res = await fetch(url, { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(ORIGINAL_WAIT_MS) }).catch(() => null)
    if (!res?.ok || Number(res.headers.get('content-length') ?? 0) > MAX_ORIGINAL) {
      void res?.body?.cancel()
      return null
    }
    const input = Buffer.from(await res.arrayBuffer())
    if (input.length > MAX_ORIGINAL) return null
    const out = await resizing(async () => {
      const img = sharp(input, { failOn: 'none', limitInputPixels: 80_000_000 })
      const { format } = await img.metadata()
      if (!format || format === 'svg') return null
      return img.rotate().resize({ width, withoutEnlargement: true }).webp({ quality }).toBuffer()
    })
    return out === BUSY ? null : out
  })
}

type Answer = Picture | null | typeof BUSY
type OwnBucket = () => Promise<string | null>

async function readOrMake(src: string, width: number, quality: number, file: string, ownBucket: OwnBucket): Promise<Answer> {
  const place = picturePlace(src, width, quality, await ownBucket().catch(() => null))
  const stored = place?.keep ? await readStored(place.keep.url) : null
  if (stored) {
    keepOnDisk(file, stored).catch(() => {})
    return { body: stored, from: 'store' }
  }
  const body = await make(place?.original ?? src, width, quality).catch(() => null)
  if (!body || body === BUSY) return body
  keepOnDisk(file, body).catch(() => {})
  const keep = place?.keep
  if (keep) later(() => keepInStore(keep, body))
  return { body, from: 'made' }
}

const inflight = new Map<string, Promise<Answer>>()

/**
 * The size of `src` at `width`: from this pod's disk, else the bucket, else made now (and kept); BUSY when too many
 * wait to be made. `ownBucket` names the asking store's bucket, asked only when the disk has no copy.
 */
export async function getPicture(src: string, width: number, quality: number, ownBucket: OwnBucket = async () => null): Promise<Answer> {
  const name = `${digest(src).slice(0, 40)}-w${width}q${quality}.webp`
  let job = inflight.get(name)
  if (!job) {
    const file = path.join(diskDir(), name)
    job = readFile(file)
      .then(body => ({ body, from: 'disk' as const }), () => readOrMake(src, width, quality, file, ownBucket))
      .finally(() => inflight.delete(name))
    inflight.set(name, job)
  }
  return job
}
