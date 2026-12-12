import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

const homeSections = vi.hoisted(() => vi.fn())
const load = vi.hoisted(() => vi.fn())
const getPublishedTheme = vi.hoisted(() => vi.fn())

vi.mock('@/lib/catalog/homepage-model', () => ({
  homeSections,
  toHomeModelJson: (m: object) => ({ ...m, json: true }),
}))
vi.mock('@/lib/site/store', () => ({ getPublishedTheme }))
vi.mock('@jeffi/site-blocks', () => ({
  themeCssVars: () => ({ '--c-primary': '#111', '--radius-md': '8px', '--font-body': 'serif' }),
}))

import { GET, OPTIONS } from '@storefront/app/api/(public)/home/route'

const get = (qs = '') => GET(new NextRequest(`http://localhost/api/home${qs}`))

describe('/api/home', () => {
  beforeEach(() => {
    load.mockReset().mockImplementation(async (sections: { id: string }[]) => ({ for: sections.map(x => x.id) }))
    homeSections.mockReset().mockResolvedValue({ audience: 'store', sections: [], load })
    getPublishedTheme.mockReset().mockResolvedValue(null)
  })

  it('OPTIONS answers 204', async () => {
    expect((await OPTIONS()).status).toBe(204)
  })

  it('defaults to the web surface and flags a legacy app build when no surface is sent', async () => {
    const res = await get()
    expect(homeSections).toHaveBeenCalledWith(expect.objectContaining({ surface: 'web', legacyClient: true }))
    expect(await res.json()).toEqual({ audience: 'store', sections: [], data: { for: [] }, json: true, theme: null })
    expect(res.headers.get('cache-control')).toContain('s-maxage=120')
  })

  it('serves the app surface and exposes only colour and radius theme vars', async () => {
    getPublishedTheme.mockResolvedValue({ any: 'theme' })
    const res = await get('?surface=app')
    expect(homeSections).toHaveBeenCalledWith(expect.objectContaining({ surface: 'app', legacyClient: false }))
    expect((await res.json()).theme).toEqual({ vars: { '--c-primary': '#111', '--radius-md': '8px' } })
    expect(getPublishedTheme).toHaveBeenCalledWith('store')
  })

  it('uses the business theme for the business audience, falling back to the store theme', async () => {
    getPublishedTheme.mockRejectedValueOnce(new Error('nope')).mockResolvedValueOnce({ t: 1 })
    const res = await get('?audience=business')
    expect(getPublishedTheme).toHaveBeenNthCalledWith(1, 'business')
    expect(getPublishedTheme).toHaveBeenNthCalledWith(2, 'store')
    expect((await res.json()).theme).not.toBeNull()
  })

  it('surfaces a model build failure', async () => {
    homeSections.mockRejectedValue(new Error('db'))
    await expect(get()).rejects.toThrow('db')
  })

  it('lazy=N fills the first N sections and lists the rest as pending', async () => {
    homeSections.mockResolvedValue({ audience: 'store', sections: [{ id: 'a' }, { id: 'b' }, { id: 'c' }], load })
    const body = await (await get('?surface=app&lazy=1')).json()
    expect(load).toHaveBeenCalledWith([{ id: 'a' }])
    expect(body.sections).toHaveLength(3)
    expect(body.pending).toEqual(['b', 'c'])
  })

  it('ids= serves just those sections, without theme or pending', async () => {
    homeSections.mockResolvedValue({ audience: 'store', sections: [{ id: 'a' }, { id: 'b' }, { id: 'c' }], load })
    const body = await (await get('?surface=app&ids=c,a,zz')).json()
    expect(load).toHaveBeenCalledWith([{ id: 'a' }, { id: 'c' }])
    expect(body).toEqual({ audience: 'store', sections: [{ id: 'a' }, { id: 'c' }], data: { for: ['a', 'c'] }, json: true })
    expect(getPublishedTheme).not.toHaveBeenCalled()
  })
})
