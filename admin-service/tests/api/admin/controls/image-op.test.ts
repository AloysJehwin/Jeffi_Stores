import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn(), withTransaction: vi.fn() }))
vi.mock('@/lib/shared/s3', () => ({
  uploadImportFile: vi.fn(async () => 'imports/staged-hero.jpg'),
  getImportFile: vi.fn(async () => Buffer.from([1, 2, 3])),
  uploadProductImage: vi.fn(async () => ({
    url: 'https://cdn.test/new.jpg', thumbnailUrl: 'https://cdn.test/new-t.jpg', s3Key: 'products/p/new.jpg', s3ThumbnailKey: 'products/p/t/new.jpg',
    fileName: 'hero.jpg', fileSize: 3, mimeType: 'image/jpeg', width: 800, height: 600,
  })),
  copyGalleryImageToProduct: vi.fn(async () => ({ url: 'https://cdn.test/g.png', thumbnailUrl: 'https://cdn.test/g-t.png', s3Key: 'products/p/g.png', s3ThumbnailKey: 'products/p/t/g.png' })),
}))
vi.mock('@/lib/catalog/product-media', () => ({ syncLegacyImagesToMedia: vi.fn() }))

import core from '../../../../../infra/shared/i18n/messages/en/admin.core.json'
import { applyImageOp, forgetStaged, readImageForm, stageImage, stagedBytes } from '@admin/app/api/(admin)/admin/controls/image-op'
import { queryMany } from '@/lib/shared/db'
import { copyGalleryImageToProduct, getImportFile, uploadImportFile, uploadProductImage } from '@/lib/shared/s3'
import { syncLegacyImagesToMedia } from '@/lib/catalog/product-media'

const msg = core.api.controls
const P1 = '11111111-1111-4111-8111-111111111111'
const P2 = '22222222-2222-4222-8222-222222222222'
const GALLERY = { s3_key: 'gallery/g.png', s3_thumbnail_key: 'gallery/t/g.png', file_name: 'g.png', file_size: 5, mime_type: 'image/png', width: 10, height: 10 }

function form(fields: Record<string, string>, file: File | null = new File([new Uint8Array([1, 2, 3])], 'hero.jpg', { type: 'image/jpeg' })) {
  const fd = new FormData()
  for (const [k, v] of Object.entries({ operation: 'set_images', product_ids: JSON.stringify([P1, P2]), slot: '1', ...fields })) fd.append(k, v)
  if (file) fd.append('image_0', file)
  return fd
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(queryMany).mockResolvedValue([{ product_id: P1 }] as any)
})

describe('readImageForm', () => {
  it('refuses what is not an image replacement', async () => {
    expect(await readImageForm(form({ operation: 'set_price' }))).toEqual({ error: msg.unsupportedMultipart, status: 400 })
    expect(await readImageForm(form({ product_ids: '[]' }))).toEqual({ error: msg.productIdsRequired, status: 400 })
    expect(await readImageForm(form({ product_ids: 'not json' }))).toEqual({ error: msg.productIdsRequired, status: 400 })
    expect(await readImageForm(form({ slot: '0' }))).toEqual({ error: msg.invalidImageSlot, status: 400 })
    expect(await readImageForm(form({}, null))).toEqual({ error: msg.imageRequired, status: 400 })
    expect(queryMany).not.toHaveBeenCalled()
  })

  it('takes pictures only', async () => {
    const r = await readImageForm(form({}, new File(['%PDF'], 'spec.pdf', { type: 'application/pdf' })))
    expect(r).toEqual({ error: core.controls.images.badType.replace('{name}', 'spec.pdf'), status: 400 })
  })

  it('finds a gallery image or says it is gone', async () => {
    vi.mocked(queryMany).mockResolvedValueOnce([] as any)
    expect(await readImageForm(form({ gallery_image_id: 'g-missing' }, null))).toEqual({ error: msg.galleryImageNotFound, status: 404 })
    vi.mocked(queryMany).mockResolvedValueOnce([GALLERY] as any).mockResolvedValueOnce([{ product_id: P1 }] as any)
    const r = await readImageForm(form({ gallery_image_id: 'g1' }, null))
    expect(r).toMatchObject({ ids: [P1], gallery: GALLERY, file: null })
  })

  it('keeps the products that have the slot and counts the others as skipped', async () => {
    const r = await readImageForm(form({ product_ids: JSON.stringify([P1, P2, P1, 'not-a-uuid']), slot: '2', alt_text: '  Front view ' }))
    expect(r).toMatchObject({ ids: [P1], skipped: 1, slot: 2, alt: 'Front view', gallery: null })
    expect(vi.mocked(queryMany).mock.calls[0][1]).toEqual([[P1, P2], 1])
  })

  it('refuses when no chosen product has the slot', async () => {
    vi.mocked(queryMany).mockResolvedValueOnce([] as any)
    expect(await readImageForm(form({ slot: '3' }))).toEqual({ error: msg.noImageInSlot.replace('{slot}', '3'), status: 400 })
  })
})

describe('stageImage', () => {
  it('stages an upload, so a job resumed after a restart still has it', async () => {
    const file = new File([new Uint8Array([9, 8])], 'hero.jpg', { type: 'image/jpeg' })
    const o = await stageImage({ ids: [P1], skipped: 0, slot: 1, alt: null, file, gallery: null })
    expect(o).toEqual({ slot: 1, alt: null, upload: { key: 'imports/staged-hero.jpg', name: 'hero.jpg', type: 'image/jpeg' } })
    expect(vi.mocked(uploadImportFile).mock.calls[0][1]).toBe('hero.jpg')
  })

  it('keeps a gallery image as it is', async () => {
    expect(await stageImage({ ids: [P1], skipped: 0, slot: 2, alt: 'x', file: null, gallery: GALLERY })).toEqual({ slot: 2, alt: 'x', gallery: GALLERY })
    expect(uploadImportFile).not.toHaveBeenCalled()
  })

  it('reads the staged bytes once per job', async () => {
    await stagedBytes('imports/once.jpg')
    await stagedBytes('imports/once.jpg')
    expect(getImportFile).toHaveBeenCalledTimes(1)
    forgetStaged('imports/once.jpg')
    await stagedBytes('imports/once.jpg')
    expect(getImportFile).toHaveBeenCalledTimes(2)
  })
})

describe('applyImageOp', () => {
  const OLD = { id: 'img1', product_id: P1, image_url: 'u', display_order: 0, is_primary: true, alt_text: 'Old alt' }
  const db = () => {
    const query = vi.fn(async (sql: string, _p?: any) => ({ rows: /^SELECT/.test(sql) ? [OLD] : /RETURNING id$/.test(sql) ? [{ id: 'img9' }] : [] }))
    return { query }
  }

  it('replaces the slot with the staged upload and keeps the old row for a rollback', async () => {
    const d = db()
    const r = await applyImageOp(d, { slot: 1, alt: null, upload: { key: 'imports/a.jpg', name: 'hero.jpg', type: 'image/jpeg' } }, [P1])
    expect(uploadProductImage).toHaveBeenCalledWith(expect.any(File), P1)
    expect(d.query.mock.calls[0][0]).toMatch(/FOR UPDATE$/)
    expect(d.query.mock.calls[1]).toEqual(['DELETE FROM product_images WHERE id = $1', ['img1']])
    const insert = d.query.mock.calls[2][1]
    expect(insert.slice(0, 3)).toEqual([P1, 'https://cdn.test/new.jpg', 'https://cdn.test/new-t.jpg'])
    expect(insert.slice(-3)).toEqual(['Old alt', 0, true])
    expect(syncLegacyImagesToMedia).toHaveBeenCalledWith(P1, d)
    // The row made here is kept by id: a rollback takes out only that one.
    expect(r).toEqual({ updated: 1, snapshot: { productImages: [{ product_id: P1, rows: [OLD], made: 'img9' }] }, logValue: { slot: 1 } })
    forgetStaged('imports/a.jpg')
  })

  it('copies a gallery image, with the alt text given', async () => {
    const d = db()
    await applyImageOp(d, { slot: 2, alt: 'Side view', gallery: GALLERY }, [P1])
    expect(copyGalleryImageToProduct).toHaveBeenCalledWith('gallery/g.png', 'gallery/t/g.png', P1)
    const insert = d.query.mock.calls[2][1]
    expect(insert.slice(-3)).toEqual(['Side view', 1, true])
  })

  it('fails the product that lost its slot since the job started', async () => {
    const d = { query: vi.fn(async () => ({ rows: [] })) }
    await expect(applyImageOp(d, { slot: 4, alt: null, gallery: GALLERY }, [P1])).rejects.toThrow(msg.noImageInSlot.replace('{slot}', '4'))
    expect(copyGalleryImageToProduct).not.toHaveBeenCalled()
  })
})
