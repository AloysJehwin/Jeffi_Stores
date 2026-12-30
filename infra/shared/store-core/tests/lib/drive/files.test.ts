// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ put: vi.fn(), insert: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryMany: vi.fn(), queryOne: h.insert }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ resolveTenantId: async () => 't1' }))
vi.mock('@/lib/shared/s3', () => ({ computeBlurhash: vi.fn() }))
vi.mock('@/lib/vault/storage', () => ({ getStorageDriver: () => ({ put: h.put, delete: vi.fn() }) }))
vi.mock('@/lib/vault/files', async original => ({
  ...(await original<typeof import('@/lib/vault/files')>()),
  bumpUsage: vi.fn(), claimUsage: async () => true, getCommittedLimits: async () => ({ maxFileBytes: 1e9 }),
}))

import { storeFile } from '@/lib/drive/files'

/** The start of an MP4 file of this brand. */
const mp4 = (brand: string) => Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from(`ftyp${brand}`), Buffer.alloc(32)])
const store = (name: string, mime: string, bytes: Buffer) => storeFile({ name, mime, bytes, folderId: null, source: 'whatsapp' })

beforeEach(() => {
  vi.clearAllMocks()
  h.insert.mockResolvedValue({ id: 'f1' })
})

describe('what a stored file must be', () => {
  it.each(['M4A ', 'mp42', 'isom'])('takes a recording of a phone, whatever its MP4 brand (%s)', async brand => {
    await store('audio.m4a', 'audio/mp4', mp4(brand))
    expect(h.put).toHaveBeenCalledWith(expect.stringMatching(/\.m4a$/), expect.any(Buffer), 'audio/mp4')
  })

  it('still refuses a file that is not what it says', async () => {
    await expect(store('audio.m4a', 'audio/mp4', Buffer.from('%PDF-1.7 not a recording'))).rejects.toMatchObject({ status: 415 })
    await expect(store('song.mp3', 'audio/mpeg', mp4('mp42'))).rejects.toMatchObject({ status: 415 })
    expect(h.put).not.toHaveBeenCalled()
  })
})
