// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ place: vi.fn() }))
vi.mock('@controller/lib/outreach/site-picture', () => ({ placeSentPicture: h.place }))
// The tool only needs str; the real module pulls in the whole outreach stack.
vi.mock('@controller/lib/outreach/agent/tools/common', () => ({
  str: (description: string, maxLength = 500) => ({ type: 'string', description, maxLength }),
}))

import { usePicture } from '@controller/lib/outreach/agent/tools/picture'

const CID = '11111111-1111-1111-1111-111111111111'
const LINK = `/api/admin/ecom/outreach/contacts/${CID}/media/33333333-3333-3333-3333-333333333333`
const contact = { id: CID, status: 'preview_sent', showcase_site_id: '22222222-2222-2222-2222-222222222222', owner_id: null }
const ctx = { channel: 'whatsapp', actor: 'outreach:agent', job: null, call: null, run: { id: 'r1' }, language: 'en', now: new Date('2026-12-29T06:00:00Z'), scriptVersion: 'x', contact } as any

beforeEach(() => {
  vi.resetAllMocks()
})

describe('usePicture', () => {
  it('is a WhatsApp-only write tool; as is logo, photo or work', () => {
    expect(usePicture.name).toBe('usePicture')
    expect(usePicture.channels).toEqual(['whatsapp'])
    expect(usePicture.effect).toBe('write')
    expect(usePicture.inputSchema).toMatchObject({ required: ['as'], properties: { as: { enum: ['logo', 'photo', 'work'] } } })
    expect(usePicture.args.safeParse({ as: 'banner' }).success).toBe(false)
    expect(usePicture.args.safeParse({}).success).toBe(false)
    expect(usePicture.args.safeParse({ as: 'work', caption: 'x'.repeat(201) }).success).toBe(false)
    expect(usePicture.args.parse({ as: 'logo', file: ` ${LINK} `, caption: ' Our logo ' })).toEqual({ as: 'logo', file: LINK, caption: 'Our logo' })
  })

  it('hands as, file and caption to placeSentPicture with the contact, and says where the picture went', async () => {
    for (const [use, where] of [['logo', 'logo'], ['photo', 'opening photo'], ['work', 'photo of their work']] as const) {
      h.place.mockResolvedValueOnce({ ok: true, as: use, url: 'https://cdn.example.com/showcase/new.webp', fileId: 'f1' })
      const r = await usePicture.run(ctx, { as: use, file: LINK, caption: 'Our shop' })
      expect(h.place).toHaveBeenLastCalledWith(contact, { as: use, file: LINK, caption: 'Our shop' })
      expect(r).toEqual({ ok: true, data: { placed: use, note: expect.stringContaining(where) }, detail: { as: use, fileId: 'f1' } })
    }
    h.place.mockResolvedValueOnce({ ok: true, as: 'logo', url: 'https://cdn.example.com/showcase/new.webp', fileId: 'f2' })
    await usePicture.run(ctx, { as: 'logo' })
    expect(h.place).toHaveBeenLastCalledWith(contact, { as: 'logo', file: undefined, caption: undefined })
  })

  it('each refusal is an error with its own note for the agent', async () => {
    const codes = ['no_site', 'site_claimed', 'no_picture', 'picture_not_kept', 'not_a_picture', 'too_large', 'not_saved', 'not_shown'] as const
    const notes = new Set<string>()
    for (const error of codes) {
      h.place.mockResolvedValueOnce({ ok: false, error })
      const r = await usePicture.run(ctx, { as: 'photo' })
      expect(r).toEqual({ ok: false, error, data: { note: expect.any(String) }, detail: { reason: error } })
      notes.add(r.data!.note as string)
    }
    expect(notes.size).toBe(codes.length)
  })

  it('a picture the page does not show is never said to be on the website; one that was not kept is asked for again', async () => {
    h.place.mockResolvedValueOnce({ ok: false, error: 'not_shown' }).mockResolvedValueOnce({ ok: false, error: 'picture_not_kept' })
    expect((await usePicture.run(ctx, { as: 'work' })).data!.note).toMatch(/kept with their website.*never say it is on the website/)
    expect((await usePicture.run(ctx, { as: 'logo' })).data!.note).toMatch(/send it once more/)
  })
})
