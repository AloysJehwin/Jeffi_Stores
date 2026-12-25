import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'

import { LiveBuildLine, liveBuild, newestPage, newlyFinished, pagesInProgress } from '@controller/app/(ecom)/ecom/onboard/_studio/LiveBuild'

const t = (key: string) => key
const plan = {
  pages: [
    { key: 'store:home', label: 'Home', enabled: true },
    { key: 'store:header', label: 'Header', enabled: true },
    { key: 'store:lookbook', label: 'Lookbook', enabled: true },
    { key: 'store:journal', label: 'Journal', enabled: false },
  ],
}
const session = (over: Record<string, unknown> = {}) =>
  ({ status: 'building', plan, pages: { 'store:home': {} }, progress: { done: ['store:home'], failed: [], total: 3, at: '' }, ...over }) as any

describe('live build', () => {
  it('reads the pages being designed, and the latest page started from older progress', () => {
    expect(pagesInProgress(session({ progress: { building: ['store:home', 'store:lookbook'], done: [], failed: [], total: 3, at: '' } }))).toEqual(['store:lookbook'])
    expect(pagesInProgress(session({ progress: { page: 'store:lookbook', done: [], failed: [], total: 3, at: '' } }))).toEqual(['store:lookbook'])
    expect(pagesInProgress(session({ status: 'ready', progress: { building: ['store:lookbook'], done: [], failed: [], total: 3, at: '' } }))).toEqual([])
  })

  it('counts the planned pages and names the one being designed with its section', () => {
    const live = liveBuild(session({ progress: { page: 'store:lookbook', building: ['store:lookbook'], sections: { 'store:lookbook': { index: 0, total: 3, label: 'Hero' } }, done: [], failed: [], total: 3, at: '' } }), t)
    expect(live).toEqual({ built: 1, total: 3, page: { key: 'store:lookbook', label: 'Lookbook', section: { index: 0, total: 3, label: 'Hero' } } })
    expect(liveBuild(session({ status: 'ready' }), t)).toBeNull()
  })

  it('moves to the newest finished page the preview can show', () => {
    const s = session({ progress: { done: ['store:home', 'store:lookbook', 'store:header'], failed: [], total: 3, at: '' } })
    expect(newestPage(s, ['store:lookbook', 'store:header'])).toBe('store:lookbook')
    expect(newestPage(s, ['store:header', 'store:card'])).toBeUndefined()
  })

  it('a build running elsewhere moves the page list on, and draws the preview again only for a page newly finished', () => {
    const seen = new Set(['store:home'])
    const on = (label: string, index: number) => ({ page: 'store:lookbook', building: ['store:lookbook'], sections: { 'store:lookbook': { index, total: 3, label } }, done: ['store:home'], failed: [], total: 3, at: '' })
    const first = session({ progress: on('Hero', 0) })
    expect(newlyFinished(seen, first)).toEqual([])
    expect(liveBuild(first, t)?.page?.section?.label).toBe('Hero')
    const later = session({ progress: on('Story', 2) })
    expect(newlyFinished(seen, later)).toEqual([])
    expect(liveBuild(later, t)?.page?.section?.label).toBe('Story')
    const finished = session({ pages: { 'store:home': {}, 'store:lookbook': {} }, progress: { done: ['store:home', 'store:lookbook'], failed: [], total: 3, at: '' } })
    expect(newlyFinished(seen, finished)).toEqual(['store:lookbook'])
    expect(newlyFinished(seen, finished)).toEqual([])
  })

  it('draws the progress line', () => {
    render(<LiveBuildLine live={{ built: 2, total: 5, page: { key: 'store:lookbook', label: 'Lookbook' } }} />)
    expect(screen.getByText('Building your site · 2 of 5 pages')).toBeInTheDocument()
    expect(screen.getByText('Designing Lookbook')).toBeInTheDocument()
  })
})
