import { describe, expect, it } from 'vitest'
import { cleanContent } from '@/lib/showcase/clean'
import { pictureSpot, shapeOfAspect, shapeOfRatio, withPicture } from '@/lib/showcase/spots'
import { emptyShowcaseContent, type ShowcaseContent } from '@/lib/showcase/types'
import { contentCredits, pictureView } from '@/lib/showcase/views'

const b = { name: 'Brownie House', profession: 'Home baker' }
const img = (n: string) => `https://cdn.test/${n}.webp`
const stock = 'https://cdn.test/stock/pexels-9.webp'
const credit = { name: 'S. Iyer', url: null, source: 'pexels' as const, pageUrl: 'https://www.pexels.com/photo/9/' }
const content = (c: Partial<ShowcaseContent>): ShowcaseContent => ({ ...emptyShowcaseContent(), ...c })
const shown = (c: ShowcaseContent, n: number) => Array.from({ length: n }, (_, i) => pictureView(b, c, i).image)

describe('a picture put in a place of the page', () => {
  it('fills a blank place and leaves the ones before it blank', () => {
    const c = withPicture(content({}), 'page:2', { image: img('new') })
    expect(shown(c, 3)).toEqual([null, null, img('new')])
  })

  it('swaps the page picture shown there, and only that one', () => {
    const c = withPicture(content({ pictures: [{ image: img('a') }, { image: img('b'), ai: true }] }), 'page:1', { image: img('new') })
    expect(shown(c, 2)).toEqual([img('a'), img('new')])
    expect(c.pictures).toHaveLength(2)
    expect(c.pictures![1].ai).toBeUndefined()
  })

  it('shows over a work photo, which stays in the work', () => {
    const work = [{ title: 'Cake', image: img('w1') }, { title: 'Pie', image: img('w2') }]
    const c = withPicture(content({ work, pictures: [{ image: img('a') }] }), 'page:0', { image: img('new') })
    expect(shown(c, 3)).toEqual([img('new'), img('w2'), img('a')])
    expect(c.work).toEqual(work)
    // Changed again: the same place, not another one added.
    const again = withPicture(c, 'page:0', { image: img('newer') })
    expect(shown(again, 3)).toEqual([img('newer'), img('w2'), img('a')])
    expect(again.pictures).toHaveLength(2)
  })

  it('keeps to the limit by dropping the last picture without a place', () => {
    const pictures = Array.from({ length: 6 }, (_, i) => ({ image: img(`p${i}`) }))
    const c = withPicture(content({ work: [{ title: '', image: img('w') }], pictures }), 'page:0', { image: img('new') })
    expect(c.pictures).toHaveLength(6)
    expect(c.pictures!.map(p => p.image)).not.toContain(img('p5'))
    expect(pictureView(b, c, 0).image).toBe(img('new'))
  })

  it('finds a service by the order the page shows, skipping ones with no title', () => {
    const services = [{ title: '' }, { title: 'Brownies' }, { title: 'Cakes', image: stock, credit }]
    const c = content({ services })
    expect(pictureSpot(b, c, 'service:0')).toMatchObject({ subject: 'Brownies', image: null, own: false })
    const next = withPicture(c, 'service:1', { image: img('cake') })
    expect(next.services[2]).toMatchObject({ title: 'Cakes', image: img('cake') })
    expect(next.services[2].credit).toBeUndefined()
    expect(next.services[1].image).toBeUndefined()
  })

  it('takes only the owner’s own photo for their work, and no unknown place', () => {
    const c = content({ work: [{ title: 'Cake', image: img('w') }] })
    expect(pictureSpot(b, c, 'work:0')).toMatchObject({ own: true, subject: 'Cake' })
    for (const id of ['work:4', 'page:6', 'service:0', 'hero:1', 'page:-1']) expect(pictureSpot(b, c, id)).toBeNull()
    expect(withPicture(c, 'hero:1', { image: img('x') })).toBe(c)
  })

  it('survives the save, with the credit of a stock photo only while it is there', () => {
    const c = withPicture(withPicture(content({ services: [{ title: 'Brownies' }] }), 'page:1', { image: stock, credit }), 'service:0', { image: stock, credit })
    const saved = cleanContent(c)
    expect(saved.pictures).toEqual([{ image: stock, credit, at: 1 }])
    expect(saved.services[0]).toMatchObject({ image: stock, credit })
    expect(contentCredits(saved)).toEqual([credit, credit])
    expect(cleanContent({ ...saved, services: [{ ...saved.services[0], image: img('own') }] }).services[0].credit).toBeUndefined()
    expect(cleanContent({ pictures: [{ image: img('a'), at: 9 }] }).pictures).toEqual([{ image: img('a') }])
  })
})

describe('the shape of a place', () => {
  it('is the nearest one a photo is searched in', () => {
    expect([2.4, 1.33, 1, 0.8, 0, NaN].map(shapeOfRatio)).toEqual(['wide', 'landscape', 'square', 'portrait', 'landscape', 'landscape'])
    expect(['16:9', '4:3', '1:1', '4:5', 'auto', undefined].map(shapeOfAspect)).toEqual(['wide', 'landscape', 'square', 'portrait', 'landscape', 'landscape'])
  })
})
