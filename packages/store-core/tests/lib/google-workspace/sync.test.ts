// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ query: vi.fn(), queryMany: vi.fn(), queryOne: vi.fn(), createFolder: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ query: h.query, queryMany: h.queryMany, queryOne: h.queryOne }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ resolveTenantId: async () => 't1' }))
vi.mock('@/lib/drive/access', () => ({ atLeast: () => true, folderLevel: async () => 'manage' }))
vi.mock('@/lib/drive/files', () => ({
  DriveError: class extends Error { constructor(message: string, readonly status: number) { super(message) } },
  logDriveAccess: vi.fn(), readFileBytes: vi.fn(), replaceFileContent: vi.fn(), storeFile: vi.fn(),
}))
vi.mock('@/lib/google-workspace/connection', () => ({ workspaceToken: async () => 'token' }))
vi.mock('@/lib/google-workspace/links', () => ({ linksForFolder: async () => [], saveLink: vi.fn() }))
vi.mock('@/lib/google-workspace/drive-api', () => ({
  getFile: async (_token: string, id: string) => ({ id, name: id, mimeType: 'folder' }),
  isFolder: () => true, listAll: async () => ({ files: [], more: false }), createFolder: h.createFolder,
}))

import { linkFolder, syncNow } from '@/lib/google-workspace/sync'
import type { DriveActor } from '@/lib/drive/access'

const actor: DriveActor = { adminId: 'a1', role: 'admin', scopes: ['*'] }
const FOLDER = '11111111-1111-1111-1111-111111111111'

beforeEach(() => {
  vi.resetAllMocks()
  h.createFolder.mockImplementation(async (_token: string, name: string) => ({ id: `g-${name}`, name }))
  h.queryMany.mockResolvedValue([])
})

describe('folders with files from chats', () => {
  it.each(['support', 'support:s1', 'outreach', 'outreach:c1'])('cannot be linked or synced (%s)', async system_key => {
    h.queryOne.mockResolvedValue({ id: FOLDER, system_key })
    await expect(linkFolder(actor, FOLDER, 'g1')).rejects.toMatchObject({ status: 400 })
    await expect(syncNow(actor, FOLDER)).rejects.toMatchObject({ status: 400 })
    expect(h.query).not.toHaveBeenCalled()
  })

  it('stay behind when the folder around them syncs', async () => {
    h.queryOne.mockImplementation(async (sql: string) => (sql.includes('drive_google_folders') ? { folder_id: FOLDER, synced_under: null, google_folder_id: 'g1' } : { id: FOLDER, system_key: null }))
    h.queryMany.mockImplementation(async (sql: string, [folderId]: string[]) =>
      sql.includes('FROM drive_folders') && folderId === FOLDER
        ? [{ id: 'o1', name: 'Outreach', system_key: 'outreach' }, { id: 's1', name: 'Support', system_key: 'support' }, { id: 'd1', name: 'Docs', system_key: null }]
        : []
    )
    await syncNow(actor, FOLDER)
    expect(h.createFolder.mock.calls.map(c => c[1])).toEqual(['Docs'])
  })
})
