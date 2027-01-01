// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { optimizedUrl, picturePath, readPicturePath, srcSetFor } from '@/lib/shared/image-url'

const WEBP = Buffer.from('RIFF\0\0\0\0WEBPVP8 made')
const h = vi.hoisted(() => ({
  jobs: [] as (() => Promise<unknown>)[],
  sent: [] as any[],
  sendFails: false,
  resized: [] as number[],
  format: 'jpeg' as string | undefined,
}))
vi.mock('next/server', () => ({ after: (job: () => Promise<unknown>) => void h.jobs.push(job) }))
vi.mock('@aws-sdk/client-s3', () => ({
  S3Client: class {
    async send(cmd: { input: unknown }) {
      if (h.sendFails) throw Object.assign(new Error('denied'), { name: 'AccessDenied' })
      h.sent.push(cmd.input)
    }
  },
  PutObjectCommand: class {
    input: unknown
    constructor(input: unknown) {
      this.input = input
    }
  },
}))
vi.mock('sharp', () => ({
  default: () => {
    let width = 0
    const chain: any = {
      metadata: async () => ({ format: h.format }),
      rotate: () => chain,
      resize: (o: { width: number }) => ((width = o.width), chain),
      webp: () => chain,
      toBuffer: async () => (h.resized.push(width), Buffer.from('RIFF\0\0\0\0WEBPVP8 made')),
    }
    return chain
  },
}))

const fetchMock = vi.fn()
const answer = (status: number, body?: Buffer) => new Response(body ? new Uint8Array(body) : null, { status })
const CDN_SRC = 'https://dm9rri2wgl1e.cloudfront.net/products/1/photo.jpg'

describe('picture paths', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('sends remote originals to /pic and keeps site files on the optimizer', () => {
    vi.stubEnv('JEFFI_APP', 'storefront')
    const pic = optimizedUrl(CDN_SRC, 200)
    expect(pic).toMatch(/^\/pic\/w256q70\/[A-Za-z0-9_-]+\.webp$/)
    expect(optimizedUrl('/images/hero.jpg', 200)).toBe('/_next/image?url=%2Fimages%2Fhero.jpg&w=256&q=70')
    expect(optimizedUrl('https://elsewhere.example/a.jpg', 200)).toBe('https://elsewhere.example/a.jpg')
    expect(optimizedUrl('https://dm9rri2wgl1e.cloudfront.net/a.gif', 200)).toBe('https://dm9rri2wgl1e.cloudfront.net/a.gif')
    expect(srcSetFor(CDN_SRC, '64px')).toContain('/pic/w64q70/')
  })

  it("keeps Next's optimizer outside the shop, where /pic is not served", () => {
    for (const app of ['showcase', 'admin', 'business']) {
      vi.stubEnv('JEFFI_APP', app)
      expect(optimizedUrl(CDN_SRC, 200)).toBe(`/_next/image?url=${encodeURIComponent(CDN_SRC)}&w=256&q=70`)
    }
  })

  it('takes an original in one spelling only, and leaves the others untouched', () => {
    vi.stubEnv('JEFFI_APP', 'storefront')
    const others = [
      `${CDN_SRC}?a=1`,
      `${CDN_SRC}?v=1&a=2`,
      `${CDN_SRC}?`,
      `${CDN_SRC}#1`,
      CDN_SRC.replace('https://', 'https://u@'),
      CDN_SRC.replace('dm9rri2wgl1e', 'DM9RRI2WGL1E'),
      CDN_SRC.replace('.net/', '.net:443/'),
      CDN_SRC.replace('photo', '%70hoto'),
      CDN_SRC.replace('/products/', '/products/x/../'),
    ]
    for (const other of others) {
      expect(optimizedUrl(other, 200)).toBe(other)
      expect(srcSetFor(other)).toBeUndefined()
      const [, , size, file] = picturePath(other, 256).split('/')
      expect(readPicturePath(size, file)).toBeNull()
    }
    expect(optimizedUrl(`${CDN_SRC}?v=1735480000000`, 200)).toMatch(/^\/pic\/w256q70\//)
  })

  it('reads back what it wrote, query and all', () => {
    const src = 'https://jeffi-tenant-shop.s3.us-east-1.amazonaws.com/branding/logo.png?v=17'
    const [, , size, file] = picturePath(src, 640).split('/')
    expect(readPicturePath(size, file)).toEqual({ src, width: 640, quality: 70 })
  })

  it('refuses sizes, qualities and hosts it never writes', () => {
    const [, , , file] = picturePath(CDN_SRC, 640).split('/')
    expect(readPicturePath('w641q70', file)).toBeNull()
    expect(readPicturePath('w640q90', file)).toBeNull()
    expect(readPicturePath('w640q75', file)).not.toBeNull()
    const [, , , other] = picturePath('https://elsewhere.example/a.jpg', 640).split('/')
    expect(readPicturePath('w640q70', other)).toBeNull()
    const [, , , plain] = picturePath('http://dm9rri2wgl1e.cloudfront.net/a.jpg', 640).split('/')
    expect(readPicturePath('w640q70', plain)).toBeNull()
    expect(readPicturePath('w640q70', '!!!!!!!!.webp')).toBeNull()
    expect(readPicturePath('w640q70', `${file.slice(0, -5)}.png`)).toBeNull()
  })
})

describe('pictures', () => {
  let dir: string
  let pictures: typeof import('@/lib/shared/pictures')
  const files = async () => (await readdir(path.join(dir, '.next/cache/pictures')).catch(() => [] as string[])).filter(f => f.endsWith('.webp'))
  const pic = async (...a: Parameters<typeof pictures.getPicture>) => {
    const got = await pictures.getPicture(...a)
    if (got === pictures.BUSY) throw new Error('busy')
    return got
  }
  const TENANT = 'https://jeffi-tenant-shop.s3.amazonaws.com/products/9/b.jpg'

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'pictures-'))
    vi.spyOn(process, 'cwd').mockReturnValue(dir)
    vi.stubGlobal('fetch', fetchMock)
    vi.stubEnv('CLOUDFRONT_URL', 'https://dm9rri2wgl1e.cloudfront.net/')
    vi.stubEnv('S3_BUCKET_NAME', 'jeffi-stores-bucket')
    vi.stubEnv('S3_KEY_PREFIX', 'dev')
    vi.stubEnv('AWS_REGION', 'us-east-1')
    Object.assign(h, { jobs: [], sent: [], sendFails: false, resized: [], format: 'jpeg' })
    fetchMock.mockReset()
    vi.resetModules()
    pictures = await import('@/lib/shared/pictures')
  })
  afterEach(async () => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 20 })
  })

  it("keeps sizes beside the original: the platform's bucket through the CDN, and the asking store's bucket", () => {
    const cdn = pictures.picturePlace(CDN_SRC, 256, 70)!
    expect(cdn.original).toBe(CDN_SRC)
    expect(cdn.keep!.bucket).toBe('jeffi-stores-bucket')
    expect(cdn.keep!.key).toMatch(/^dev\/_pic\/v1\/[0-9a-f]{32}\/w256q70\.webp$/)
    expect(cdn.keep!.url).toBe(`https://dm9rri2wgl1e.cloudfront.net/${cdn.keep!.key}`)
    const direct = pictures.picturePlace('https://jeffi-stores-bucket.s3.us-east-1.amazonaws.com/stock/a.webp', 640, 70)!
    expect(direct.keep!.url.startsWith('https://dm9rri2wgl1e.cloudfront.net/dev/_pic/v1/')).toBe(true)
    expect(direct.original).toBe('https://dm9rri2wgl1e.cloudfront.net/stock/a.webp')
    const own = pictures.picturePlace(TENANT, 640, 70, 'jeffi-tenant-shop')!
    expect(own.keep!.bucket).toBe('jeffi-tenant-shop')
    expect(own.keep!.url).toBe(`https://jeffi-tenant-shop.s3.us-east-1.amazonaws.com/${own.keep!.key}`)
    expect(pictures.picturePlace('https://elsewhere.example/a.jpg', 640, 70)).toBeNull()
  })

  it("keeps another store's sizes, and those of a versioned original, on the disk only", async () => {
    expect(pictures.picturePlace(TENANT, 640, 70)).toEqual({ original: TENANT, keep: null })
    expect(pictures.picturePlace(TENANT, 640, 70, 'jeffi-tenant-other')!.keep).toBeNull()
    expect(pictures.picturePlace('https://jeffi-stores-bucket.s3.us-east-1.amazonaws.com/stock/a.webp?v=2', 640, 70)).toEqual({
      original: 'https://dm9rri2wgl1e.cloudfront.net/stock/a.webp?v=2',
      keep: null,
    })
    fetchMock.mockImplementation(async () => answer(200, Buffer.from('jpeg bytes')))
    expect((await pic(TENANT, 640, 70, async () => 'jeffi-tenant-other'))?.from).toBe('made')
    expect((await pic(`${CDN_SRC}?v=2`, 640, 70))?.from).toBe('made')
    expect(fetchMock.mock.calls.map(c => c[0])).toEqual([TENANT, `${CDN_SRC}?v=2`])
    expect(h.jobs).toEqual([])
    await vi.waitFor(async () => expect(await files()).toHaveLength(2))
  })

  it('holds six originals at once and, past a hundred waiting, says busy', async () => {
    const held: ((r: Response) => void)[] = []
    let open = false
    fetchMock.mockImplementation(() => (open ? Promise.resolve(answer(200, Buffer.from('jpeg bytes'))) : new Promise<Response>(r => held.push(r))))
    const answered: unknown[] = []
    const asks = Array.from({ length: 107 }, (_, i) =>
      pictures.getPicture(`https://jeffi-tenant-x.s3.amazonaws.com/p/${i}.jpg`, 64, 70).then(a => (answered.push(a), a))
    )
    await vi.waitFor(() => expect(answered).toEqual([pictures.BUSY]))
    expect(held).toHaveLength(6)
    open = true
    held.forEach(r => r(answer(200, Buffer.from('jpeg bytes'))))
    expect((await Promise.all(asks)).filter(a => a === pictures.BUSY)).toHaveLength(1)
    expect(h.resized).toHaveLength(106)
    await vi.waitFor(async () => expect(await files()).toHaveLength(106))
  })

  it('makes a size once, keeps it in the bucket and on disk, then reads it from disk', async () => {
    fetchMock.mockImplementation(async (url: string) => (url.includes('/_pic/') ? answer(403) : answer(200, Buffer.from('jpeg bytes'))))
    const first = await pic(CDN_SRC, 256, 70)
    expect(first?.from).toBe('made')
    expect(h.resized).toEqual([256])
    expect(h.sent).toEqual([])
    await Promise.all(h.jobs.map(job => job()))
    expect(h.sent).toEqual([
      expect.objectContaining({
        Bucket: 'jeffi-stores-bucket',
        Key: pictures.picturePlace(CDN_SRC, 256, 70)!.keep!.key,
        ContentType: 'image/webp',
        CacheControl: 'public, max-age=31536000, immutable',
      }),
    ])
    await vi.waitFor(async () => expect(await files()).toHaveLength(1))
    fetchMock.mockClear()
    expect((await pic(CDN_SRC, 256, 70))?.from).toBe('disk')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('reads a size another pod or release made from the bucket', async () => {
    fetchMock.mockResolvedValue(answer(200, WEBP))
    const got = await pic(CDN_SRC, 640, 70)
    expect(got?.from).toBe('store')
    expect(got?.body.equals(WEBP)).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(h.resized).toEqual([])
    expect(h.jobs).toEqual([])
  })

  it('makes it again when the bucket holds something that is not a WebP', async () => {
    fetchMock.mockImplementation(async (url: string) => answer(200, Buffer.from(url.includes('/_pic/') ? '<html>' : 'jpeg bytes')))
    expect((await pic(CDN_SRC, 640, 70))?.from).toBe('made')
  })

  it('makes a size requested twice at once only once', async () => {
    fetchMock.mockImplementation(async (url: string) => (url.includes('/_pic/') ? answer(403) : answer(200, Buffer.from('jpeg bytes'))))
    const [a, b] = await Promise.all([pic(CDN_SRC, 384, 70), pic(CDN_SRC, 384, 70)])
    expect(a).toBe(b)
    expect(h.resized).toEqual([384])
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('answers nothing for a missing original or an SVG', async () => {
    fetchMock.mockResolvedValue(answer(404))
    expect(await pic(CDN_SRC, 640, 70)).toBeNull()
    fetchMock.mockImplementation(async (url: string) => (url.includes('/_pic/') ? answer(403) : answer(200, Buffer.from('<svg/>'))))
    h.format = 'svg'
    expect(await pic(CDN_SRC, 828, 70)).toBeNull()
    expect(h.resized).toEqual([])
  })

  it('leaves a bucket it may not write alone for a while', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    fetchMock.mockImplementation(async (url: string) => (url.includes('/_pic/') ? answer(403) : answer(200, Buffer.from('jpeg bytes'))))
    h.sendFails = true
    await pic(CDN_SRC, 64, 70)
    await pic(CDN_SRC, 96, 70)
    for (const job of h.jobs) await job()
    expect(h.jobs).toHaveLength(2)
    expect(warn).toHaveBeenCalledTimes(1)
  })
})
