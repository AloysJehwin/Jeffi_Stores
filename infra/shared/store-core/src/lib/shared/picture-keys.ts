import { createHash } from 'node:crypto'
import { IMAGE_QUALITIES, IMAGE_WIDTHS } from './image-url'

// Where /pic keeps an original's sizes in its bucket (pictures.ts), so that deleting the original finds them (s3.ts).

export const digest = (s: string) => createHash('sha256').update(s).digest('hex')

export const sizeKey = (src: string, width: number, quality: number) => `_pic/v1/${digest(src).slice(0, 32)}/w${width}q${quality}.webp`

/** Every size that may be kept of an original. */
export const sizeKeys = (src: string) => IMAGE_WIDTHS.flatMap(w => IMAGE_QUALITIES.map(q => sizeKey(src, w, q)))
