// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ getFileRow: vi.fn(), readFileBytes: vi.fn(), downloadMedia: vi.fn() }))
vi.mock('@/lib/drive/files', () => ({ getFileRow: h.getFileRow, readFileBytes: h.readFileBytes }))
vi.mock('@/lib/shared/messaging', () => ({ getWhatsAppProvider: async () => ({ downloadMedia: h.downloadMedia }) }))
vi.mock('@/lib/messaging/tenant-senders', () => ({ getTenantSender: vi.fn(), PLATFORM_TENANT_ID: 'platform' }))
vi.mock('@/lib/shared/whatsapp', () => ({ sendSupportReplyWhatsApp: vi.fn(), sendWhatsAppDirect: vi.fn() }))
vi.mock('@/lib/shared/send-by-template', () => ({ sendByTemplate: vi.fn() }))
vi.mock('@/lib/shared/s3', () => ({ getImportFile: vi.fn(), presignObjectGet: vi.fn(), putObjectBuffer: vi.fn() }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: vi.fn() }) }))
vi.mock('@controller/lib/outreach/whatsapp', () => ({ captureMode: () => false }))
vi.mock('@controller/lib/outreach/suppress', () => ({ isSuppressed: async () => false }))
vi.mock('@controller/lib/team-whatsapp/store', () => ({ blockOf: vi.fn(), getConversationRow: vi.fn(), hasTeamNumber: vi.fn(), insertMessage: vi.fn(), settleMessage: vi.fn(), windowOpen: vi.fn() }))

import { mediaBytes } from '@controller/lib/team-whatsapp/deliver'

const FILE = '33333333-3333-4333-8333-333333333333'

beforeEach(() => vi.clearAllMocks())

describe('mediaBytes: a file outreach kept (drive:<id>)', () => {
  it('reads our copy in the Drive, never the provider', async () => {
    const row = { id: FILE, mime_type: 'image/jpeg' }
    h.getFileRow.mockResolvedValue(row)
    h.readFileBytes.mockResolvedValue(Buffer.from('jpeg-bytes'))
    expect(await mediaBytes({ ref: `drive:${FILE}`, mime: 'image/jpeg' })).toEqual({ bytes: Buffer.from('jpeg-bytes'), mime: 'image/jpeg' })
    expect(h.getFileRow).toHaveBeenCalledWith(FILE)
    expect(h.readFileBytes).toHaveBeenCalledWith(row)
    expect(h.downloadMedia).not.toHaveBeenCalled()
  })

  it('a file gone from the Drive is no media', async () => {
    h.getFileRow.mockResolvedValue(null)
    await expect(mediaBytes({ ref: `drive:${FILE}` })).rejects.toThrow('no media')
    expect(h.downloadMedia).not.toHaveBeenCalled()
  })
})
