import sharp from 'sharp'
import { queryOne } from '@/lib/shared/db'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { presignObjectGet, putObjectBuffer } from '@/lib/shared/s3'
import { logMilestone } from './events'
import { photoStampLines } from './logic'
import { getSession } from './session-core'
import { PackingError, type PackPhoto, type PhotoKind } from './types'

export const MAX_PHOTO_BYTES = 8 * 1024 * 1024
export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']
export const PHOTO_KINDS: PhotoKind[] = ['proof', 'sealed', 'damage', 'label']

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

function stampSvg(width: number, lines: string[]): { svg: Buffer; height: number } {
  const size = Math.max(14, Math.round(width * 0.022))
  const height = Math.round(size * 2.9)
  const text = lines.map((l, i) => `<text x="${Math.round(size * 0.7)}" y="${Math.round(size * (1.35 + i * 1.2))}" font-family="Arial, Helvetica, sans-serif" font-size="${size}" fill="#fff">${esc(l)}</text>`).join('')
  return { height, svg: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#000" fill-opacity="0.6"/>${text}</svg>`) }
}

/** Rotates by EXIF, caps the size and burns the time, packer, order, AWB and weight into the bottom strip. */
export async function stampPhoto(input: Buffer, lines: string[]): Promise<Buffer> {
  const base = await sharp(input).rotate().resize(1600, 1600, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer({ resolveWithObject: true })
  const { svg, height } = stampSvg(base.info.width, lines)
  return sharp(base.data).composite([{ input: svg, top: Math.max(0, base.info.height - height), left: 0 }]).jpeg({ quality: 85 }).toBuffer()
}

export async function storePhoto(sessionId: string, admin: { adminId: string; name: string | null }, file: { buffer: Buffer; type: string }, opts: { kind?: string; packageId?: string | null } = {}): Promise<PackPhoto> {
  if (!PHOTO_TYPES.includes(file.type)) throw new PackingError('Use a JPEG, PNG or WebP photo', 400)
  if (file.buffer.length > MAX_PHOTO_BYTES) throw new PackingError('Photo is over 8 MB', 413)
  const kind = (PHOTO_KINDS as string[]).includes(opts.kind ?? '') ? (opts.kind as PhotoKind) : 'proof'
  const s = await getSession(sessionId)
  const order = await queryOne<{ order_number: string; awb_number: string | null }>(`SELECT order_number, awb_number FROM orders WHERE id = $1`, [s.orderId])
  const pkg = opts.packageId ? await queryOne<{ id: string; awb_number: string | null; weight_grams: number | null }>(`SELECT id, awb_number, weight_grams FROM order_packages WHERE id = $1 AND pack_session_id = $2`, [opts.packageId, sessionId]) : null
  const awb = pkg?.awb_number ?? order?.awb_number ?? null
  const weight = pkg?.weight_grams ?? null
  const { timeZone, isIndia } = await getStoreRegion()
  let stamped: Buffer
  try {
    stamped = await stampPhoto(file.buffer, photoStampLines({ at: new Date(), packer: admin.name, orderNumber: order?.order_number ?? '', awb, weightGrams: weight, timeZone, isIndia }))
  } catch {
    throw new PackingError('That file could not be read as a photo', 400)
  }
  const key = await putObjectBuffer(`packing/${s.orderId}/${Date.now()}-${kind}.jpg`, stamped, 'image/jpeg')
  const row = await queryOne(
    `INSERT INTO pack_photos (session_id, order_id, package_id, kind, s3_key, taken_by, taken_by_name, awb_number, weight_grams)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
    [sessionId, s.orderId, pkg?.id ?? null, kind, key, admin.adminId, admin.name, awb, weight]
  )
  await logMilestone(sessionId, s.orderId, admin.adminId, 'photo', { photoId: row.id, kind })
  return { id: row.id, packageId: row.package_id ?? null, kind, url: await presignObjectGet(key), takenByName: row.taken_by_name ?? null, awbNumber: row.awb_number ?? null, weightGrams: row.weight_grams == null ? null : Number(row.weight_grams), createdAt: row.created_at }
}
