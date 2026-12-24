import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/finance/bank-reconciliation/imports', () => ({ undoImport: vi.fn() }))

import { DELETE } from '@admin/app/api/(admin)/admin/financial/bank/imports/[id]/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { undoImport } from '@/lib/finance/bank-reconciliation/imports'

const ID = '11111111-1111-4111-8111-111111111111'
const del = (id = ID) => DELETE(new NextRequest(`http://localhost/api/admin/financial/bank/imports/${id}`, { method: 'DELETE' }), { params: Promise.resolve({ id }) })

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1' } as any)
})

describe('DELETE /api/admin/financial/bank/imports/[id]', () => {
  it.each([[401], [403]])('passes through the %i from requireAdminScope', async (status) => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status }) as any)
    expect((await del()).status).toBe(status)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'financial:write')
    expect(undoImport).not.toHaveBeenCalled()
  })

  it('404s an id that is not a uuid', async () => {
    const res = await del('imp-1')
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'not_found' })
    expect(undoImport).not.toHaveBeenCalled()
  })

  it('undoes the import for the admin and returns what was removed and kept', async () => {
    vi.mocked(undoImport).mockResolvedValue({ removed: 4, kept: 1 })
    const res = await del()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ removed: 4, kept: 1 })
    expect(undoImport).toHaveBeenCalledWith(ID, 'a1')
  })

  it.each([['already_undone', 409], ['not_found', 404]])('maps %s to %i', async (error, status) => {
    vi.mocked(undoImport).mockResolvedValue(error as any)
    const res = await del()
    expect(res.status).toBe(status)
    expect(await res.json()).toEqual({ error })
  })
})
