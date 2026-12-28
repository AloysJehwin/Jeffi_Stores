import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('server-only', () => ({}))
const s3 = vi.hoisted(() => ({ putObjectBuffer: vi.fn<(...a: any[]) => any>() }))
vi.mock('@/lib/shared/s3', () => s3)

import { fileDisposition, storeIncidentFile } from '@controller/lib/owner-support/incidents/files'
import { FILE_ACCEPT, MEDIA_MAX_BYTES, mediaKind, teamMediaUrl } from '@controller/lib/owner-support/incidents/types'
import { media } from '../../../components/support/incidents/incident-fixtures'

// Only the length is read before storing: no need to hold 25 MB.
const up = (mime: string, size: number, name: string | null = 'shot.png') => ({ bytes: { length: size } as unknown as Buffer, mime, name, field: () => null })

beforeEach(() => {
  vi.clearAllMocks()
  s3.putObjectBuffer.mockImplementation(async (key: string) => key)
})

describe('mediaKind', () => {
  it.each([
    ['image/png', 'image'],
    ['IMAGE/JPEG', 'image'],
    ['video/mp4', 'video'],
    ['audio/ogg; codecs=opus', 'audio'],
    ['application/pdf', 'document'],
    ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'document'],
  ])('%s is %s', (mime, kind) => expect(mediaKind(mime)).toBe(kind))

  it.each([['image/svg+xml'], ['text/html'], ['audio/amr'], [''], [null]])('takes no %s', mime => expect(mediaKind(mime)).toBeNull())

  it('offers no type that could run in the page', () => {
    expect(FILE_ACCEPT).not.toMatch(/svg|html|javascript/)
    expect(FILE_ACCEPT.split(',').every(m => mediaKind(m))).toBe(true)
  })
})

describe('teamMediaUrl', () => {
  it('opens Team WhatsApp media through the inbox link', () => {
    expect(teamMediaUrl(media())).toBe('/api/admin/ecom/support/team-whatsapp/conversations/w1/messages/tm1/media')
  })

  it('has no link for a file whose name alone was kept', () => {
    expect(teamMediaUrl(media({ source: 'owner', conversationId: 'c1', messageId: null }))).toBeNull()
    expect(teamMediaUrl(media({ messageId: null }))).toBeNull()
  })
})

describe('storeIncidentFile', () => {
  it('stores a team file under the incident, with a safe name', async () => {
    const r = await storeIncidentFile('i1', up('image/PNG', 100, 'my shot (1).png'), 'team')
    expect(r).toEqual({ ok: true, file: { name: 'my_shot_1_.png', mime: 'image/png', size: 100, key: expect.stringMatching(/^support-incidents\/i1\/[0-9a-f-]{36}-my_shot_1_\.png$/) } })
    expect(s3.putObjectBuffer.mock.calls[0][2]).toBe('image/png')
  })

  it('keeps the files of owners in their own folder', async () => {
    const r = await storeIncidentFile('i1', up('video/mp4', 20 * 1024 * 1024, 'screen.mp4'), 'owner')
    expect(r.ok && r.file.key).toMatch(/^support-incidents\/i1\/owner\/[0-9a-f-]{36}-screen\.mp4$/)
  })

  it('refuses a type it does not take, before storing anything', async () => {
    expect(await storeIncidentFile('i1', up('image/svg+xml', 10), 'team')).toEqual({ ok: false, status: 415, error: 'incidents.unsupportedFile' })
    expect(s3.putObjectBuffer).not.toHaveBeenCalled()
  })

  it('holds each kind to its own size', async () => {
    expect((await storeIncidentFile('i1', up('video/mp4', MEDIA_MAX_BYTES.video, 'v.mp4'), 'team')).ok).toBe(true)
    expect(await storeIncidentFile('i1', up('image/png', MEDIA_MAX_BYTES.image + 1), 'team')).toEqual({ ok: false, status: 413, error: 'incidents.fileTooLarge' })
    expect(await storeIncidentFile('i1', up('audio/mpeg', MEDIA_MAX_BYTES.audio + 1, 'a.mp3'), 'team')).toMatchObject({ ok: false, status: 413 })
    expect(MEDIA_MAX_BYTES.video).toBeGreaterThan(MEDIA_MAX_BYTES.image)
  })
})

describe('fileDisposition', () => {
  it.each([
    ['clip.mp4', 'video/mp4', 'inline; filename="clip.mp4"'],
    ['note.ogg', 'audio/ogg', 'inline; filename="note.ogg"'],
    ['bill.pdf', 'application/pdf', 'inline; filename="bill.pdf"'],
    ['data.csv', 'text/csv', 'attachment; filename="data.csv"'],
    ['x"; y.png', 'image/png', 'inline; filename="x_y.png"'],
  ])('%s', (name, mime, want) => expect(fileDisposition({ name, mime })).toBe(want))
})
