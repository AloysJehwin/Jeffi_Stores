// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({
  getShowcaseById: vi.fn(), updateShowcase: vi.fn(), upload: vi.fn(), session: vi.fn(), sync: vi.fn(), refit: vi.fn(),
  draw: vi.fn(), shows: vi.fn(), push: vi.fn(), inOrder: vi.fn(), remember: vi.fn(), drop: vi.fn(),
  holder: vi.fn(), getContact: vi.fn(), query: vi.fn(), keptFile: vi.fn(), keptFiles: vi.fn(), keptBytes: vi.fn(),
}))
vi.mock('@/lib/showcase/clean', () => ({ cleanBusiness: (b: unknown) => b, cleanContent: (c: unknown) => c }))
vi.mock('@/lib/showcase/store', () => ({ getShowcaseById: h.getShowcaseById, updateShowcase: h.updateShowcase }))
vi.mock('@controller/lib/showcase-builder/uploads', () => ({
  SHOWCASE_IMAGE_TYPES: ['image/jpeg', 'image/png', 'image/webp'],
  SHOWCASE_IMAGE_MAX_BYTES: 8 * 1024 * 1024,
  uploadShowcaseImage: h.upload,
}))
vi.mock('@controller/lib/showcase-builder/studio', () => ({ syncShowcaseStudio: h.sync }))
vi.mock('@controller/lib/site-studio/sessions', () => ({ getStudioSession: h.session }))
vi.mock('@controller/lib/showcase-builder/design', () => ({ refitDesign: h.refit }))
// Both on the real designs in showcase-builder/change-site.test.ts.
vi.mock('@controller/lib/showcase-builder/change-photo', () => ({ drawWithPicture: h.draw, pageShows: h.shows }))
vi.mock('@controller/lib/outreach/build/run', () => ({ pushPage: h.push }))
vi.mock('@controller/lib/outreach/build/site-queue', () => ({ inOrder: h.inOrder }))
vi.mock('@controller/lib/outreach/claim', () => ({ siteHolderId: h.holder }))
vi.mock('@controller/lib/outreach/contacts', () => ({ getContact: h.getContact }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: h.query }) }))
vi.mock('@controller/lib/outreach/public-copies', () => ({ rememberPublicCopy: h.remember, dropPublicCopy: h.drop }))
vi.mock('@controller/lib/outreach/reply-files', () => ({
  // The real rule (reply-files.test.ts covers it).
  isKeptSticker: (f: { name: string }) => f.name.startsWith('sticker-'),
  keptFile: h.keptFile,
  keptFiles: h.keptFiles,
  keptBytes: h.keptBytes,
}))

import { SHOWCASE_PAGE_KEY } from '@/lib/showcase/types'
import { placeSentPicture } from '@controller/lib/outreach/site-picture'

const CID = '11111111-1111-1111-1111-111111111111'
const SITE = '22222222-2222-2222-2222-222222222222'
const FILE = '33333333-3333-3333-3333-333333333333'
const HOLDER = 'owner-outreach'
const NEW_URL = 'https://cdn.example.com/showcase/new.webp'
const BYTES = Buffer.from('jpeg-bytes')
const work = [{ title: 'Wedding cake', image: 'https://cdn.example.com/showcase/cake.webp' }]
const pictures = [{ image: 'https://cdn.example.com/showcase/old-hero.webp', alt: 'Old', at: 0 }, { image: 'https://cdn.example.com/showcase/shop.webp', alt: 'Shop', at: 2 }]
const contact = (o: Record<string, unknown> = {}) => ({ id: CID, status: 'preview_sent', showcase_site_id: SITE, owner_id: null, ...o }) as any
const picture = (o: Record<string, unknown> = {}) => ({ id: FILE, name: 'photo-12345678.jpg', kind: 'image', mime_type: 'image/jpeg', size_bytes: '204800', ...o }) as any
const sticker = picture({ id: '44444444-4444-4444-4444-444444444444', name: 'sticker-12345678.webp', mime_type: 'image/webp' })
// A page here is just whether it shows the picture: h.shows.
const [SHOWS, PLAIN] = ['a page that shows it', 'a page without it']
const site = (o: Record<string, unknown> = {}) =>
  ({
    id: SITE,
    ownerId: HOLDER,
    status: 'draft',
    page: SHOWS,
    business: { name: 'Test Bakery', logo: 'https://cdn.example.com/showcase/old-logo.webp' },
    content: { services: [], work, reviews: [], stats: [], faqs: [], pictures },
    ...o,
  }) as any

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  h.getShowcaseById.mockResolvedValue(site())
  h.holder.mockResolvedValue(HOLDER)
  h.keptFiles.mockResolvedValue([picture()])
  h.keptFile.mockResolvedValue(picture())
  h.keptBytes.mockResolvedValue(BYTES)
  h.upload.mockResolvedValue({ url: NEW_URL, width: 800, height: 600 })
  h.updateShowcase.mockImplementation(async (id: string, patch: Record<string, unknown>) => ({ ...site(), id, ...patch }))
  h.session.mockResolvedValue({ id: 'studio-1' })
  h.sync.mockResolvedValue({ id: 'studio-1' })
  h.refit.mockResolvedValue(true)
  h.draw.mockResolvedValue({ shown: true, drawn: true })
  h.shows.mockImplementation((s: { page: string }) => s.page === SHOWS)
  h.push.mockResolvedValue(true)
  h.inOrder.mockImplementation((_id: string, fn: () => unknown) => fn())
  h.remember.mockResolvedValue(undefined)
  h.drop.mockResolvedValue(undefined)
  h.getContact.mockResolvedValue(contact())
  h.query.mockResolvedValue({ rows: [] })
})

/** The site's row as the calls change it, from `o`. */
const liveRow = (o: Record<string, unknown>) => {
  let row = site(o)
  h.getShowcaseById.mockImplementation(async () => row)
  h.updateShowcase.mockImplementation(async (_id: string, patch: Record<string, unknown>) => (row = { ...row, ...patch }))
  return (change: Record<string, unknown>) => void (row = { ...row, ...change })
}

describe('placeSentPicture', () => {
  it('no_site without a site, or when it is gone', async () => {
    expect(await placeSentPicture(contact({ showcase_site_id: null }), { as: 'logo' })).toEqual({ ok: false, error: 'no_site' })
    expect(h.getShowcaseById).not.toHaveBeenCalled()
    h.getShowcaseById.mockResolvedValue(null)
    expect(await placeSentPicture(contact(), { as: 'logo' })).toEqual({ ok: false, error: 'no_site' })
    expect(h.keptFiles).not.toHaveBeenCalled()
  })

  it('site_claimed for a claimed contact or a site someone else holds; nothing is read or uploaded', async () => {
    expect(await placeSentPicture(contact({ status: 'claimed' }), { as: 'photo' })).toEqual({ ok: false, error: 'site_claimed' })
    h.getShowcaseById.mockResolvedValue(site({ ownerId: 'owner-real' }))
    expect(await placeSentPicture(contact(), { as: 'photo' })).toEqual({ ok: false, error: 'site_claimed' })
    expect(h.holder).toHaveBeenCalledWith(contact())
    for (const f of [h.query, h.keptFile, h.keptFiles, h.keptBytes, h.upload, h.updateShowcase]) expect(f).not.toHaveBeenCalled()
  })

  it('an empty file takes the newest picture they sent that is not a sticker; a file goes by its id or link', async () => {
    h.keptFiles.mockResolvedValue([sticker, picture()])
    expect(await placeSentPicture(contact(), { as: 'work' })).toEqual({ ok: true, as: 'work', url: NEW_URL, fileId: FILE })
    expect(h.keptFiles).toHaveBeenCalledWith(CID, { kind: 'image', limit: 10 })
    expect(h.keptBytes).toHaveBeenCalledWith(picture())
    await placeSentPicture(contact(), { as: 'work', file: '  ' })
    await placeSentPicture(contact(), { as: 'work', file: null })
    expect(h.keptFiles).toHaveBeenCalledTimes(3)
    expect(h.keptFile).not.toHaveBeenCalled()
    const link = `/api/admin/ecom/outreach/contacts/${CID}/media/${FILE}`
    await placeSentPicture(contact(), { as: 'work', file: link })
    expect(h.keptFile).toHaveBeenCalledWith(CID, link)
    expect(h.keptFiles).toHaveBeenCalledTimes(3)
  })

  it('no_picture when nothing they sent is found, or only stickers', async () => {
    h.keptFiles.mockResolvedValue([])
    expect(await placeSentPicture(contact(), { as: 'logo' })).toEqual({ ok: false, error: 'no_picture' })
    h.keptFiles.mockResolvedValue([sticker])
    expect(await placeSentPicture(contact(), { as: 'logo' })).toEqual({ ok: false, error: 'no_picture' })
    h.keptFile.mockResolvedValue(null)
    expect(await placeSentPicture(contact(), { as: 'logo', file: FILE })).toEqual({ ok: false, error: 'no_picture' })
    expect(h.upload).not.toHaveBeenCalled()
  })

  it('not_a_picture for a sticker named outright, or anything but a JPEG, PNG or WebP image', async () => {
    const files = [sticker, picture({ kind: 'pdf', mime_type: 'application/pdf' }), picture({ mime_type: 'image/gif' }), picture({ kind: 'video', mime_type: 'video/mp4' })]
    for (const f of files) {
      h.keptFile.mockResolvedValueOnce(f)
      expect(await placeSentPicture(contact(), { as: 'photo', file: f.id })).toEqual({ ok: false, error: 'not_a_picture' })
    }
    expect(h.keptBytes).not.toHaveBeenCalled()
    expect(h.upload).not.toHaveBeenCalled()
  })

  it('too_large over the Showcase limit', async () => {
    h.keptFiles.mockResolvedValue([picture({ size_bytes: String(8 * 1024 * 1024 + 1) })])
    expect(await placeSentPicture(contact(), { as: 'logo' })).toEqual({ ok: false, error: 'too_large' })
    expect(h.upload).not.toHaveBeenCalled()
  })

  it('logo: a logo copy goes on the business, the studio follows and the design is refitted', async () => {
    const saved = site({ business: { name: 'Test Bakery', logo: NEW_URL } })
    h.updateShowcase.mockResolvedValue(saved)
    expect(await placeSentPicture(contact(), { as: 'logo' })).toEqual({ ok: true, as: 'logo', url: NEW_URL, fileId: FILE })
    expect(h.upload).toHaveBeenCalledWith(BYTES, HOLDER, 'logo')
    expect(h.updateShowcase).toHaveBeenCalledWith(SITE, { business: { name: 'Test Bakery', logo: NEW_URL } })
    expect(h.session).toHaveBeenCalledWith(HOLDER, 'showcase', SITE)
    expect(h.sync).toHaveBeenCalledWith({ id: 'studio-1' }, saved)
    expect(h.refit).toHaveBeenCalledWith(saved)
    // Without a studio session there is nothing to sync.
    h.session.mockResolvedValue(null)
    expect(await placeSentPicture(contact(), { as: 'logo' })).toMatchObject({ ok: true })
    expect(h.sync).toHaveBeenCalledTimes(1)
  })

  it('photo: a work-size copy becomes the opening photo, replacing the one at the top and keeping the others', async () => {
    expect(await placeSentPicture(contact(), { as: 'photo', caption: '  Fresh   bread\n every morning ' })).toEqual({ ok: true, as: 'photo', url: NEW_URL, fileId: FILE })
    expect(h.upload).toHaveBeenCalledWith(BYTES, HOLDER, 'work')
    const patch = h.updateShowcase.mock.calls[0][1]
    expect(patch.business).toBeUndefined()
    expect(patch.content.pictures).toEqual([{ image: NEW_URL, alt: 'Fresh bread every morning', at: 0 }, pictures[1]])
    expect(patch.content.work).toEqual(work)
    expect(h.draw).toHaveBeenCalledTimes(1)
    expect(h.draw).toHaveBeenCalledWith(expect.objectContaining({ id: SITE, content: patch.content }), 'opening')
    for (const f of [h.sync, h.refit]) expect(f).not.toHaveBeenCalled()
    // No caption: the business name; no pictures yet: just this one.
    h.getShowcaseById.mockResolvedValue(site({ content: { services: [], work: [], reviews: [], stats: [], faqs: [] } }))
    await placeSentPicture(contact(), { as: 'photo' })
    expect(h.updateShowcase.mock.calls[1][1].content.pictures).toEqual([{ image: NEW_URL, alt: 'Test Bakery', at: 0 }])
  })

  it('work: the picture leads their work, titled from the caption or "Our work"', async () => {
    await placeSentPicture(contact(), { as: 'work', caption: 'Birthday cake' })
    expect(h.upload).toHaveBeenCalledWith(BYTES, HOLDER, 'work')
    expect(h.updateShowcase.mock.calls[0][1].content.work).toEqual([{ title: 'Birthday cake', image: NEW_URL }, ...work])
    expect(h.updateShowcase.mock.calls[0][1].content.pictures).toEqual(pictures)
    expect(h.draw).toHaveBeenLastCalledWith(expect.objectContaining({ id: SITE }), 'work')
    await placeSentPicture(contact(), { as: 'work' })
    expect(h.updateShowcase.mock.calls[1][1].content.work[0]).toEqual({ title: 'Our work', image: NEW_URL })
    await placeSentPicture(contact(), { as: 'work', caption: 'a'.repeat(200) })
    expect(h.updateShowcase.mock.calls[2][1].content.work[0].title).toHaveLength(120)
  })

  it('builds on the site as it is after the upload, in the site\'s turn; gone by then, nothing is saved', async () => {
    const fresher = site({ business: { name: 'Test Bakery', logo: 'https://cdn.example.com/showcase/old-logo.webp', tagline: 'Baked fresh daily' } })
    h.getShowcaseById.mockResolvedValueOnce(site()).mockResolvedValueOnce(fresher)
    await placeSentPicture(contact(), { as: 'logo' })
    expect(h.getShowcaseById).toHaveBeenNthCalledWith(2, SITE)
    expect(h.updateShowcase).toHaveBeenLastCalledWith(SITE, { business: { name: 'Test Bakery', logo: NEW_URL, tagline: 'Baked fresh daily' } })
    expect(h.inOrder).toHaveBeenCalledWith(SITE, expect.any(Function))
    // The upload holds nobody's turn up.
    expect(h.upload.mock.invocationCallOrder[0]).toBeLessThan(h.inOrder.mock.invocationCallOrder[0])
    h.getShowcaseById.mockResolvedValueOnce(site()).mockResolvedValueOnce(null)
    expect(await placeSentPicture(contact(), { as: 'logo' })).toEqual({ ok: false, error: 'not_saved' })
    expect(h.updateShowcase).toHaveBeenCalledTimes(1)
    expect(h.drop).toHaveBeenCalledWith(NEW_URL)
  })

  it('the public copy is remembered before the site names it; when that fails, nothing is saved and the copy goes', async () => {
    await placeSentPicture(contact(), { as: 'work' })
    expect(h.remember).toHaveBeenCalledWith(CID, NEW_URL, SITE)
    expect(h.upload.mock.invocationCallOrder[0]).toBeLessThan(h.remember.mock.invocationCallOrder[0])
    expect(h.remember.mock.invocationCallOrder[0]).toBeLessThan(h.updateShowcase.mock.invocationCallOrder[0])
    expect(h.drop).not.toHaveBeenCalled()
    h.remember.mockRejectedValue(new Error('no such contact'))
    expect(await placeSentPicture(contact(), { as: 'work' })).toEqual({ ok: false, error: 'not_saved' })
    expect(h.updateShowcase).toHaveBeenCalledTimes(1)
    expect(h.drop.mock.calls).toEqual([[NEW_URL]])
  })

  it('site_claimed when it became theirs during the upload: nothing is saved or drawn and the copy goes', async () => {
    h.getContact.mockResolvedValueOnce(contact({ status: 'claimed' }))
    expect(await placeSentPicture(contact(), { as: 'photo' })).toEqual({ ok: false, error: 'site_claimed' })
    expect(h.getContact).toHaveBeenCalledWith(CID)
    h.getShowcaseById.mockResolvedValueOnce(site()).mockResolvedValueOnce(site({ ownerId: 'owner-real' }))
    expect(await placeSentPicture(contact(), { as: 'photo' })).toEqual({ ok: false, error: 'site_claimed' })
    for (const f of [h.updateShowcase, h.draw, h.push]) expect(f).not.toHaveBeenCalled()
    expect(h.drop.mock.calls).toEqual([[NEW_URL], [NEW_URL]])
  })

  it('not_saved when the site cannot be updated; nothing is synced or refitted', async () => {
    h.updateShowcase.mockResolvedValue(null)
    expect(await placeSentPicture(contact(), { as: 'logo' })).toEqual({ ok: false, error: 'not_saved' })
    expect(h.session).not.toHaveBeenCalled()
    expect(h.refit).not.toHaveBeenCalled()
    h.updateShowcase.mockRejectedValue(new Error('db down'))
    expect(await placeSentPicture(contact(), { as: 'logo' })).toEqual({ ok: false, error: 'not_saved' })
    // Erased while it was uploaded.
    h.getContact.mockResolvedValue(null)
    expect(await placeSentPicture(contact(), { as: 'logo' })).toEqual({ ok: false, error: 'not_saved' })
    expect(h.updateShowcase).toHaveBeenCalledTimes(2)
    expect(h.drop.mock.calls).toEqual([[NEW_URL], [NEW_URL], [NEW_URL]])
  })

  it('not_saved when the picture cannot be read or uploaded; the site is left as it was', async () => {
    h.upload.mockRejectedValue(new Error('bad image'))
    expect(await placeSentPicture(contact(), { as: 'logo' })).toEqual({ ok: false, error: 'not_saved' })
    h.upload.mockResolvedValue({ url: NEW_URL, width: 800, height: 600 })
    h.keptBytes.mockRejectedValue(new Error('object gone'))
    expect(await placeSentPicture(contact(), { as: 'photo' })).toEqual({ ok: false, error: 'not_saved' })
    for (const f of [h.updateShowcase, h.remember, h.drop]) expect(f).not.toHaveBeenCalled()
  })

  it('a studio or design failure after the save still places the picture', async () => {
    h.sync.mockRejectedValue(new Error('studio busy'))
    h.refit.mockRejectedValue(new Error('no recipe'))
    expect(await placeSentPicture(contact(), { as: 'logo' })).toEqual({ ok: true, as: 'logo', url: NEW_URL, fileId: FILE })
    expect(h.refit).toHaveBeenCalledTimes(1)
    expect(console.warn).toHaveBeenCalledTimes(2)
    h.session.mockRejectedValue(new Error('db down'))
    expect(await placeSentPicture(contact(), { as: 'logo' })).toMatchObject({ ok: true })
    expect(h.sync).toHaveBeenCalledTimes(1)
  })
})

describe('placeSentPicture: whether the page shows it', () => {
  it('not_shown when the page has no place for it: the picture stays with the site and nothing is published', async () => {
    for (const as of ['logo', 'photo', 'work'] as const) {
      liveRow({ page: PLAIN })
      h.draw.mockResolvedValue({ shown: false, drawn: false })
      h.refit.mockResolvedValue(false)
      expect(await placeSentPicture(contact(), { as })).toEqual({ ok: false, error: 'not_shown' })
    }
    expect(h.updateShowcase).toHaveBeenCalledTimes(3)
    for (const f of [h.push, h.drop]) expect(f).not.toHaveBeenCalled()
  })

  it('a live site gets the page drawn again by publishing it; one not drawn again shows it at once', async () => {
    const change = liveRow({ status: 'live', page: PLAIN })
    const session = { id: 'studio-1', pages: { [SHOWCASE_PAGE_KEY]: SHOWS } }
    h.session.mockResolvedValue(session)
    h.push.mockImplementation(async () => (change({ page: SHOWS }), true))
    expect(await placeSentPicture(contact(), { as: 'photo' })).toMatchObject({ ok: true })
    expect(h.push.mock.calls).toEqual([[expect.objectContaining({ id: SITE, status: 'live', page: PLAIN }), session]])
    h.draw.mockResolvedValue({ shown: true, drawn: false })
    expect(await placeSentPicture(contact(), { as: 'photo' })).toMatchObject({ ok: true })
    expect(h.push).toHaveBeenCalledTimes(1)
    // Drawn again in another version, though the page shows the picture either way.
    h.draw.mockResolvedValue({ shown: true, drawn: true })
    expect(await placeSentPicture(contact(), { as: 'photo' })).toMatchObject({ ok: true })
    expect(h.push).toHaveBeenCalledTimes(2)
  })

  it('a draft shows the drawn page already; when that copy failed, it is made up for', async () => {
    const change = liveRow({ page: PLAIN })
    h.session.mockResolvedValue({ id: 'studio-1', pages: { [SHOWCASE_PAGE_KEY]: SHOWS } })
    h.draw.mockImplementationOnce(async () => (change({ page: SHOWS }), { shown: true, drawn: true }))
    expect(await placeSentPicture(contact(), { as: 'work' })).toMatchObject({ ok: true })
    expect(h.push).not.toHaveBeenCalled()
    change({ page: PLAIN })
    h.push.mockImplementationOnce(async () => (change({ page: SHOWS }), true))
    expect(await placeSentPicture(contact(), { as: 'work' })).toMatchObject({ ok: true })
    expect(h.push).toHaveBeenCalledTimes(1)
  })

  it('a page that cannot be published is said so; one claimed while it was drawn is not published', async () => {
    const change = liveRow({ status: 'live', page: PLAIN })
    h.push.mockRejectedValueOnce(new Error('does not compile'))
    expect(await placeSentPicture(contact(), { as: 'photo' })).toEqual({ ok: false, error: 'not_shown' })
    expect(console.warn).toHaveBeenCalledTimes(1)
    h.draw.mockImplementationOnce(async () => (change({ ownerId: 'owner-real' }), { shown: true, drawn: true }))
    expect(await placeSentPicture(contact(), { as: 'photo' })).toEqual({ ok: false, error: 'not_shown' })
    expect(h.push).toHaveBeenCalledTimes(1)
    expect(h.drop).not.toHaveBeenCalled()
  })
})

describe('placeSentPicture: their newest picture', () => {
  const newest = (...media: Record<string, unknown>[]) => h.query.mockResolvedValue({ rows: [{ media }] })

  it('is the one of the newest message with a picture, whatever file was kept last', async () => {
    newest({ kind: 'image', kept: true, file_id: FILE })
    expect(await placeSentPicture(contact(), { as: 'logo' })).toMatchObject({ ok: true, fileId: FILE })
    expect(h.query).toHaveBeenCalledWith(expect.stringMatching(/ORDER BY m\.created_at DESC LIMIT 1/), [CID])
    expect(h.keptFile).toHaveBeenLastCalledWith(CID, FILE)
    // Sent as a file, and next to a file that is no picture.
    newest({ kind: 'document', mime: 'image/png', kept: true, file_id: 'doc-1' })
    await placeSentPicture(contact(), { as: 'logo' })
    expect(h.keptFile).toHaveBeenLastCalledWith(CID, 'doc-1')
    newest({ kind: 'image', kept: true, file_id: FILE }, { kind: 'document', mime: 'application/pdf', kept: true, file_id: 'doc-1' })
    await placeSentPicture(contact(), { as: 'logo' })
    expect(h.keptFile).toHaveBeenLastCalledWith(CID, FILE)
    expect(h.keptFiles).not.toHaveBeenCalled()
  })

  it('picture_not_kept when that one could not be kept, no_picture when it was deleted since: never an older one', async () => {
    const pdf = { kind: 'document', mime: 'application/pdf', kept: true, file_id: 'doc-1' }
    for (const lost of [{ kind: 'image', mime: 'image/jpeg' }, { kind: 'document', mime: 'image/png' }]) {
      newest({ ...lost, kept: false }, pdf)
      expect(await placeSentPicture(contact(), { as: 'logo' })).toEqual({ ok: false, error: 'picture_not_kept' })
    }
    newest({ kind: 'image', kept: true, file_id: FILE })
    h.keptFile.mockResolvedValue(null)
    expect(await placeSentPicture(contact(), { as: 'logo' })).toEqual({ ok: false, error: 'no_picture' })
    expect(h.keptFile.mock.calls).toEqual([[CID, FILE]])
    for (const f of [h.keptFiles, h.upload]) expect(f).not.toHaveBeenCalled()
  })
})
