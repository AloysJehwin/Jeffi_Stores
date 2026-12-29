// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const h = vi.hoisted(() => ({
  getWhatsAppProvider: vi.fn(), downloadMedia: vi.fn(),
  getFileRow: vi.fn(), readFileBytes: vi.fn(), storeFile: vi.fn(), ensureSystemFolder: vi.fn(),
  tx: vi.fn(), queryMany: vi.fn(), queryOne: vi.fn(), bumpUsage: vi.fn(), del: vi.fn(),
}))
vi.mock('@/lib/shared/messaging', () => ({ getWhatsAppProvider: h.getWhatsAppProvider }))
vi.mock('@/lib/drive/files', () => ({ getFileRow: h.getFileRow, readFileBytes: h.readFileBytes, storeFile: h.storeFile }))
vi.mock('@/lib/drive/folders', () => ({ ensureSystemFolder: h.ensureSystemFolder }))
vi.mock('@/lib/shared/db', () => ({ queryMany: h.queryMany, queryOne: h.queryOne, withTransaction: (fn: (db: unknown) => unknown) => fn({ query: h.tx }) }))
vi.mock('@/lib/vault/files', () => ({ bumpUsage: h.bumpUsage }))
vi.mock('@/lib/vault/storage', () => ({ getStorageDriver: () => ({ delete: h.del }) }))

import { eraseKeptFiles, eraseLeftFiles, isKeptSticker, keepReplyMedia, keptBytes, keptFile, keptFiles, mediaUrl } from '@controller/lib/outreach/reply-files'
import type { InboundMediaRef } from '@controller/lib/outreach/reply-media'

const CID = '11111111-1111-1111-1111-111111111111'
const OTHER = '22222222-2222-2222-2222-222222222222'
const F1 = '33333333-3333-3333-3333-333333333333'
const F2 = '44444444-4444-4444-4444-444444444444'
const MB = 1024 * 1024
const BYTES = Buffer.from('file-bytes')
const contact = { id: CID, business_name: 'Test Bakery', owner_name: 'Test Owner' }
const opts = { number: 'customer' as const, providerMessageId: 'wamid.HBgM12345678' }
const image: InboundMediaRef = { kind: 'image', mime: 'image/jpeg', ref: 'MEDIA1', caption: 'our new logo' }
const pdf: InboundMediaRef = { kind: 'document', mime: 'application/pdf', ref: 'MEDIA2', name: 'menu.pdf' }
const link = (fileId: string) => `/api/admin/ecom/outreach/contacts/${CID}/media/${fileId}`
const row = (o: Record<string, unknown> = {}) =>
  ({ id: F1, folder_id: 'folder-contact', name: 'photo-12345678.jpg', mime_type: 'image/jpeg', kind: 'image', size_bytes: '2048', storage_key: 'drive/f1.jpg', thumbnail_key: null, deleted_at: null, ...o }) as any

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  h.ensureSystemFolder.mockImplementation(async (key: string) => (key === 'outreach' ? 'folder-root' : 'folder-contact'))
  h.getWhatsAppProvider.mockResolvedValue({ downloadMedia: h.downloadMedia })
  h.downloadMedia.mockResolvedValue({ bytes: BYTES, mime: 'application/octet-stream' })
  // The Drive row echoes what was stored; menu.pdf gets the second id.
  h.storeFile.mockImplementation(async (i: { name: string; mime: string; bytes: Buffer }) =>
    row({ id: i.name === 'menu.pdf' ? F2 : F1, name: i.name, mime_type: i.mime, size_bytes: String(i.bytes.length) })
  )
  h.bumpUsage.mockResolvedValue(undefined)
  h.del.mockResolvedValue(undefined)
})
afterEach(() => vi.useRealTimers())

describe('keepReplyMedia', () => {
  it("downloads each file with the given number's provider and keeps it in the contact's folder", async () => {
    const out = await keepReplyMedia(contact, [image, pdf], { ...opts, number: 'ecom' })
    expect(h.getWhatsAppProvider).toHaveBeenCalledWith('ecom')
    expect(h.downloadMedia.mock.calls.map(c => c[0])).toEqual(['MEDIA1', 'MEDIA2'])
    // Private: what strangers send is not for everybody with access to the flagship's Drive.
    expect(h.ensureSystemFolder).toHaveBeenNthCalledWith(1, 'outreach', 'Outreach', { visibility: 'private' })
    expect(h.ensureSystemFolder).toHaveBeenNthCalledWith(2, `outreach:${CID}`, 'Test Bakery', { parentId: 'folder-root', visibility: 'private' })
    expect(h.storeFile).toHaveBeenCalledWith({ bytes: BYTES, name: 'photo-12345678.jpg', mime: 'image/jpeg', folderId: 'folder-contact', source: 'whatsapp', maxBytes: 5 * MB })
    expect(h.storeFile).toHaveBeenCalledWith({ bytes: BYTES, name: 'menu.pdf', mime: 'application/pdf', folderId: 'folder-contact', source: 'whatsapp', maxBytes: 100 * MB })
    expect(out).toEqual([
      { kind: 'image', mime: 'image/jpeg', url: link(F1), name: 'photo-12345678.jpg', caption: 'our new logo', size: BYTES.length, kept: true, fileId: F1 },
      { kind: 'document', mime: 'application/pdf', url: link(F2), name: 'menu.pdf', size: BYTES.length, kept: true, fileId: F2 },
    ])
    expect(mediaUrl(CID, F1)).toBe(link(F1))
  })

  it('takes the type the provider gives when the message has none, and numbers the later files', async () => {
    h.downloadMedia.mockResolvedValue({ bytes: BYTES, mime: 'application/pdf; charset=binary' })
    const out = await keepReplyMedia(contact, [{ kind: 'document', mime: 'application/octet-stream', ref: 'ME1' }, { kind: 'image', mime: 'image/png', ref: 'ME2' }], opts)
    expect(h.storeFile).toHaveBeenCalledWith(expect.objectContaining({ name: 'file-12345678.pdf', mime: 'application/pdf' }))
    expect(h.storeFile).toHaveBeenCalledWith(expect.objectContaining({ name: 'photo-12345678-2.png', mime: 'image/png' }))
    expect(out.map(m => [m.name, m.mime])).toEqual([['file-12345678.pdf', 'application/pdf'], ['photo-12345678-2.png', 'image/png']])
  })

  it('makes no folder for a reply without files, and keeps at most ten files of one message', async () => {
    expect(await keepReplyMedia(contact, [], opts)).toEqual([])
    expect(h.ensureSystemFolder).not.toHaveBeenCalled()
    expect(h.getWhatsAppProvider).not.toHaveBeenCalled()
    const refs = Array.from({ length: 12 }, (_, i): InboundMediaRef => ({ kind: 'image', mime: 'image/jpeg', ref: `M${i}` }))
    expect(await keepReplyMedia(contact, refs, opts)).toHaveLength(10)
    expect(h.downloadMedia).toHaveBeenCalledTimes(10)
  })

  it('names the folder after the business, else the owner, else the contact', async () => {
    const folderName = async (c: { business_name?: string | null; owner_name?: string | null }) => {
      h.ensureSystemFolder.mockClear()
      await keepReplyMedia({ id: CID, ...c }, [image], opts)
      return h.ensureSystemFolder.mock.calls[1][1]
    }
    expect(await folderName({ business_name: ' Test Bakery ', owner_name: 'Test Owner' })).toBe('Test Bakery')
    expect(await folderName({ business_name: null, owner_name: 'Test Owner' })).toBe('Test Owner')
    expect(await folderName({ business_name: '   ', owner_name: 'Test Owner' })).toBe('Test Owner')
    expect(await folderName({ business_name: '', owner_name: null })).toBe('Contact 11111111')
  })

  it('a failed download or store is only that file not kept, with why', async () => {
    h.downloadMedia.mockImplementation(async (ref: string) => {
      if (ref === 'MEDIA2') throw new Error('Media expired\n  on the provider')
      return { bytes: BYTES, mime: 'image/jpeg' }
    })
    const out = await keepReplyMedia(contact, [image, pdf], opts)
    expect(out[0]).toMatchObject({ kept: true, fileId: F1 })
    expect(out[1]).toEqual({ kind: 'document', mime: 'application/pdf', url: '', name: 'menu.pdf', kept: false, error: 'Media expired on the provider' })
    expect(h.storeFile).toHaveBeenCalledTimes(1)
    h.storeFile.mockRejectedValueOnce(new Error('Storage quota exceeded'))
    expect(await keepReplyMedia(contact, [image], opts)).toEqual([{ kind: 'image', mime: 'image/jpeg', url: '', caption: 'our new logo', kept: false, error: 'Storage quota exceeded' }])
  })

  it("a file over its kind's limit is not kept and never stored", async () => {
    h.downloadMedia.mockResolvedValue({ bytes: Buffer.alloc(5 * MB + 1), mime: 'image/jpeg' })
    const [photo, doc] = await keepReplyMedia(contact, [image, pdf], opts)
    expect(photo).toEqual({ kind: 'image', mime: 'image/jpeg', url: '', caption: 'our new logo', kept: false, error: 'too large' })
    // The same size is within a document's limit.
    expect(doc).toMatchObject({ kind: 'document', kept: true, size: 5 * MB + 1 })
    expect(h.storeFile).toHaveBeenCalledTimes(1)
    expect(h.storeFile.mock.calls[0][0]).toMatchObject({ name: 'menu.pdf', maxBytes: 100 * MB })
  })

  it('without a folder or a provider every file is "storage unavailable", and nothing is downloaded', async () => {
    h.ensureSystemFolder.mockRejectedValueOnce(new Error('db down'))
    expect(await keepReplyMedia(contact, [image, pdf], opts)).toEqual([
      { kind: 'image', mime: 'image/jpeg', url: '', caption: 'our new logo', kept: false, error: 'storage unavailable' },
      { kind: 'document', mime: 'application/pdf', url: '', name: 'menu.pdf', kept: false, error: 'storage unavailable' },
    ])
    h.getWhatsAppProvider.mockRejectedValueOnce(new Error('This store has no WhatsApp number yet'))
    expect((await keepReplyMedia(contact, [image], opts)).map(m => m.error)).toEqual(['storage unavailable'])
    expect(h.downloadMedia).not.toHaveBeenCalled()
    expect(h.storeFile).not.toHaveBeenCalled()
  })

  it('gives up on a download that hangs after 12 seconds', async () => {
    vi.useFakeTimers()
    h.downloadMedia.mockReturnValue(new Promise(() => {}))
    let out: unknown
    const p = keepReplyMedia(contact, [image], opts).then(r => (out = r))
    await vi.advanceTimersByTimeAsync(11_999)
    expect(out).toBeUndefined()
    await vi.advanceTimersByTimeAsync(1)
    await p
    expect(out).toEqual([{ kind: 'image', mime: 'image/jpeg', url: '', caption: 'our new logo', kept: false, error: 'download timed out' }])
    expect(h.storeFile).not.toHaveBeenCalled()
  })
})

describe('isKeptSticker', () => {
  it('knows a kept sticker by the name it was kept under', async () => {
    h.downloadMedia.mockResolvedValue({ bytes: BYTES, mime: 'image/webp' })
    const [sticker] = await keepReplyMedia(contact, [{ kind: 'sticker', mime: 'image/webp', ref: 'MEDIA4' }], opts)
    expect(h.storeFile.mock.calls[0][0]).toMatchObject({ name: 'sticker-12345678.webp', maxBytes: MB })
    expect(isKeptSticker({ name: sticker.name!, mime_type: 'image/webp' })).toBe(true)
    expect(isKeptSticker({ name: 'photo-12345678.jpg', mime_type: 'image/jpeg' })).toBe(false)
    expect(isKeptSticker({ name: 'my-sticker.webp', mime_type: 'image/webp' })).toBe(false)
    // A photo sent as a file that happens to be called sticker-… is still a photo.
    expect(isKeptSticker({ name: 'sticker-plan.jpg', mime_type: 'image/jpeg' })).toBe(false)
  })
})

describe('a sticker with a file name', () => {
  it('is still kept under our name, so it is known as one later', async () => {
    h.downloadMedia.mockResolvedValue({ bytes: BYTES, mime: 'image/webp' })
    await keepReplyMedia(contact, [{ kind: 'sticker', mime: 'image/webp', ref: 'MEDIA5', name: 'fun.webp' }], opts)
    expect(h.storeFile.mock.calls[0][0]).toMatchObject({ name: 'sticker-12345678.webp' })
  })
})

describe('keptFile', () => {
  it("takes the bare id or the media link (its last id) and returns the file only from this contact's folder", async () => {
    const f = row()
    h.getFileRow.mockResolvedValue(f)
    h.queryOne.mockResolvedValue({ system_key: `outreach:${CID}` })
    expect(await keptFile(CID, F1)).toBe(f)
    expect(h.queryOne).toHaveBeenCalledWith(expect.stringContaining('FROM drive_folders WHERE id = $1'), ['folder-contact'])
    expect(await keptFile(CID, link(F1))).toBe(f)
    expect(h.getFileRow.mock.calls.map(c => c[0])).toEqual([F1, F1])
  })

  it("is null for another contact's file, one outside any folder, a missing one, or a string without an id", async () => {
    h.getFileRow.mockResolvedValue(row())
    h.queryOne.mockResolvedValue({ system_key: `outreach:${OTHER}` })
    expect(await keptFile(CID, F1)).toBeNull()
    h.queryOne.mockResolvedValue(null)
    expect(await keptFile(CID, F1)).toBeNull()
    h.queryOne.mockClear()
    h.getFileRow.mockResolvedValue(row({ folder_id: null }))
    expect(await keptFile(CID, F1)).toBeNull()
    h.getFileRow.mockResolvedValue(null)
    expect(await keptFile(CID, F1)).toBeNull()
    expect(h.queryOne).not.toHaveBeenCalled()
    h.getFileRow.mockClear()
    expect(await keptFile(CID, 'photo-12345678.jpg')).toBeNull()
    expect(await keptFile(CID, '')).toBeNull()
    expect(h.getFileRow).not.toHaveBeenCalled()
  })
})

describe('keptFiles and keptBytes', () => {
  it("lists the contact's files that are not in the trash, newest first, by kind and at most 100", async () => {
    const f = row()
    h.queryMany.mockResolvedValue([f])
    expect(await keptFiles(CID, { kind: 'image', limit: 10 })).toEqual([f])
    expect(h.queryMany.mock.calls[0][0]).toMatch(/system_key = \$1 AND f\.deleted_at IS NULL[\s\S]*ORDER BY f\.created_at DESC/)
    expect(h.queryMany.mock.calls[0][1]).toEqual([`outreach:${CID}`, 'image', 10])
    await keptFiles(CID)
    expect(h.queryMany.mock.calls[1][1]).toEqual([`outreach:${CID}`, null, 20])
    await keptFiles(CID, { limit: 500 })
    expect(h.queryMany.mock.calls[2][1]).toEqual([`outreach:${CID}`, null, 100])
  })

  it('keptBytes reads the stored file', async () => {
    h.readFileBytes.mockResolvedValue(BYTES)
    const f = row()
    expect(await keptBytes(f)).toBe(BYTES)
    expect(h.readFileBytes).toHaveBeenCalledWith(f)
  })
})

describe('eraseKeptFiles', () => {
  const inFolder = (files: unknown[]) => h.tx.mockImplementation(async (sql: string) => ({ rows: sql.startsWith('SELECT id FROM drive_folders') ? [{ id: 'folder-contact' }] : sql.startsWith('DELETE FROM drive_files') ? files : [] }))
  const files = [
    row({ id: F1, storage_key: 'drive/f1.jpg', thumbnail_key: 'drive/f1.thumb.webp', size_bytes: '2048' }),
    row({ id: F2, storage_key: 'drive/f2.pdf', thumbnail_key: null, size_bytes: '100', deleted_at: '2026-12-01T00:00:00Z' }),
  ]

  it('is 0 when the contact has no folder', async () => {
    h.tx.mockResolvedValue({ rows: [] })
    expect(await eraseKeptFiles(CID)).toBe(0)
    expect(h.tx.mock.calls).toEqual([[expect.stringMatching(/FROM drive_folders WHERE system_key = \$1 FOR UPDATE$/), [`outreach:${CID}`]]])
    expect(h.del).not.toHaveBeenCalled()
    expect(h.bumpUsage).not.toHaveBeenCalled()
  })

  it('holds the folder, deletes every file (trashed ones too) with its object and thumbnail, then the folder and the usage', async () => {
    inFolder(files)
    expect(await eraseKeptFiles(CID)).toBe(2)
    expect(h.tx.mock.calls.slice(1)).toEqual([
      ['DELETE FROM drive_files WHERE folder_id = $1 OR id = ANY($2::uuid[]) RETURNING *', ['folder-contact', []]],
      ['DELETE FROM drive_folders WHERE id = $1', ['folder-contact']],
    ])
    expect(h.del.mock.calls.map(c => c[0])).toEqual(['drive/f1.jpg', 'drive/f1.thumb.webp', 'drive/f2.pdf'])
    expect(h.bumpUsage.mock.calls).toEqual([[-2148, -2]])
  })

  it('takes the files kept while the contact was erased, when their folder is gone already', async () => {
    h.tx.mockImplementation(async (sql: string) => ({ rows: sql.startsWith('DELETE FROM drive_files') ? [files[0]] : [] }))
    expect(await eraseKeptFiles(CID, [F1])).toBe(1)
    expect(h.tx.mock.calls.slice(1)).toEqual([[expect.stringContaining('DELETE FROM drive_files'), [null, [F1]]]])
    expect(h.del.mock.calls.map(c => c[0])).toEqual(['drive/f1.jpg', 'drive/f1.thumb.webp'])
  })

  it('fails inside its transaction when the storage does, so the rows stay for the next try', async () => {
    inFolder(files)
    h.del.mockRejectedValueOnce(new Error('storage down'))
    await expect(eraseKeptFiles(CID)).rejects.toThrow('storage down')
    expect(h.bumpUsage).not.toHaveBeenCalled()
  })

  it('eraseLeftFiles does the same for contacts that are gone', async () => {
    h.queryMany.mockResolvedValue([{ contact_id: CID }, { contact_id: OTHER }])
    inFolder([files[0]])
    expect(await eraseLeftFiles()).toBe(2)
    expect(h.queryMany).toHaveBeenCalledWith(expect.stringContaining('NOT EXISTS (SELECT 1 FROM outreach_contacts'))
    expect(h.tx.mock.calls.filter(c => c[0].startsWith('SELECT')).map(c => c[1])).toEqual([[`outreach:${CID}`], [`outreach:${OTHER}`]])
  })
})
