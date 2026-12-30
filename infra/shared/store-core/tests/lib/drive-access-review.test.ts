import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/shared/db', () => ({ queryMany: vi.fn(), queryOne: vi.fn() }))

import { queryMany, queryOne } from '@/lib/shared/db'
import { fileLevel, folderLevel, visibleFolderSql, type DriveActor } from '@/lib/drive/access'

const staff: DriveActor = { adminId: 'm1', role: 'moderator', scopes: ['drive:read', 'drive:write'] }
const reviewer: DriveActor = { ...staff, adminId: 'r1', review: true }
const teamFolder = [{ id: 'f1', owner_admin_id: 'owner', visibility: 'team', depth: 0 }]

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(queryMany).mockResolvedValue([])
  vi.mocked(queryOne).mockResolvedValue(null)
})

describe('a review session in the Drive', () => {
  it('lists only folders it owns', () => {
    const params: unknown[] = []
    const sql = visibleFolderSql(reviewer, v => `$${params.push(v)}`)
    expect(sql).toBe('f.owner_admin_id = $1')
    expect(params).toEqual(['r1'])
  })

  it('gets nothing from team folders or shares that staff can open', async () => {
    vi.mocked(queryMany).mockResolvedValueOnce(teamFolder as any).mockResolvedValueOnce([{ level: 'manage' }] as any)
    expect(await folderLevel(staff, 'f1')).toBe('manage')
    vi.mocked(queryMany).mockResolvedValueOnce(teamFolder as any)
    expect(await folderLevel(reviewer, 'f1')).toBeNull()
    vi.mocked(queryMany).mockResolvedValueOnce(teamFolder as any)
    vi.mocked(queryOne).mockResolvedValue({ level: 'view' } as any)
    expect(await fileLevel(reviewer, { id: 'x', folder_id: 'f1', uploaded_by_admin_id: 'owner' })).toBeNull()
  })

  it('manages what it made itself', async () => {
    vi.mocked(queryMany).mockResolvedValueOnce([{ id: 'f2', owner_admin_id: 'r1', visibility: 'private', depth: 0 }] as any)
    expect(await folderLevel(reviewer, 'f2')).toBe('manage')
    expect(await fileLevel(reviewer, { id: 'y', folder_id: null, uploaded_by_admin_id: 'r1' })).toBe('manage')
  })
})
