// The catalog's steps in the content_translation job. A failure here never stops the translation run.
import { harvestCatalogTerms } from './catalog-terms'
import { syncLocalizedSlugs } from './catalog-slugs'

const warn = (step: string) => (err: unknown) => {
  console.warn(`[content-translation] ${step} failed:`, (err as Error).message)
  return 0
}

export const beforeSweep = (): Promise<number> => harvestCatalogTerms().catch(warn('term harvest'))

export const afterDrain = (): Promise<number> => syncLocalizedSlugs().catch(warn('slug sync'))
