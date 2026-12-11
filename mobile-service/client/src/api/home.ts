import { api } from './client'
import { useHomeLayoutStore } from '../stores/homeLayoutStore'
import { useSiteThemeStore } from '../stores/siteThemeStore'
import type { HomeAudience, HomeModel, HomePage } from '../types/home'

// The app's own layout; the server falls back to the website layout until the app has sections of its own.
// A listing page's layout holds the sections placed between its products. The business audience gets the
// business homepage once one is published, the store's until then.
export async function getHome(page: HomePage = 'home', audience: HomeAudience = 'store'): Promise<HomeModel> {
  const q = `${page === 'home' ? '' : `&page=${page}`}${audience === 'business' ? '&audience=business' : ''}`
  const model = await api<HomeModel>(`/api/home?surface=app${q}`)
  // The next launch's skeleton follows this layout.
  useHomeLayoutStore.getState().remember(page, audience, model.sections)
  // The store's theme rides on the store home (older servers send none: keep what we have).
  if (page === 'home' && audience === 'store' && model.theme !== undefined) useSiteThemeStore.getState().set(model.theme?.vars ?? null)
  return model
}

// The home shell: every section, with data for the first only; `pending` lists the rest (see getHomeSections).
export async function getHomeFeed(audience: HomeAudience = 'store'): Promise<HomeModel> {
  const model = await api<HomeModel>(`/api/home?surface=app&lazy=1${audience === 'business' ? '&audience=business' : ''}`)
  useHomeLayoutStore.getState().remember('home', audience, model.sections)
  if (audience === 'store' && model.theme !== undefined) useSiteThemeStore.getState().set(model.theme?.vars ?? null)
  return model
}

/** The named sections with their final copy and data. */
export function getHomeSections(ids: string[], audience: HomeAudience = 'store'): Promise<HomeModel> {
  return api<HomeModel>(`/api/home?surface=app&ids=${ids.map(encodeURIComponent).join(',')}${audience === 'business' ? '&audience=business' : ''}`)
}
