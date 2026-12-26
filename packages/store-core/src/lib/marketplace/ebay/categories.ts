import { queryMany } from '@/lib/shared/db'
import { listedSql } from '@/lib/channels/product-choice'
import { categoryAspects, categoryTreeId, suggestCategories, type EbayCategory } from './catalog'
import type { EbayClient } from './client'
import type { EbaySite } from './config'
import { categoryChoice, saveCategoryChoice, type CategoryChoice } from './store'

// eBay's category per store category and site: eBay suggests, staff confirm, and the choice (with the details eBay
// asks for there) is kept for every product of that category.

export interface CategoryRow {
  categoryId: string | null
  categoryName: string | null
  /** A product of the category, the words eBay's suggestions start from. */
  example: string
  products: number
  site: string
  choice: CategoryChoice | null
}

/** The store categories of products chosen for eBay, one row per site. */
export async function categoriesToConfirm(sites: EbaySite[]): Promise<CategoryRow[]> {
  const cats = await queryMany<{ category_id: string | null; name: string | null; example: string; products: number }>(
    `SELECT p.category_id, c.name, MIN(p.name) AS example, COUNT(*)::int AS products
       FROM products p LEFT JOIN categories c ON c.id = p.category_id
      WHERE COALESCE(p.is_active, true) AND ${listedSql('ebay')}
      GROUP BY p.category_id, c.name ORDER BY c.name NULLS LAST`
  )
  const out: CategoryRow[] = []
  for (const c of cats) {
    for (const s of sites) out.push({ categoryId: c.category_id, categoryName: c.name, example: c.example, products: c.products, site: s.id, choice: await categoryChoice(c.category_id, s.id) })
  }
  return out
}

export async function suggestFor(app: EbayClient, site: string, words: string): Promise<EbayCategory[]> {
  return suggestCategories(app, await categoryTreeId(app, site), words)
}

/** Keeps staff's choice with the details eBay asks for in that category. */
export async function confirmCategory(app: EbayClient, input: { categoryId: string | null; site: string; ebayCategoryId: string; ebayCategoryName: string | null; condition?: string | null }): Promise<CategoryChoice> {
  const aspects = await categoryAspects(app, await categoryTreeId(app, input.site), input.ebayCategoryId)
  const choice: CategoryChoice = { ebayCategoryId: input.ebayCategoryId, ebayCategoryName: input.ebayCategoryName, aspects, condition: input.condition || 'NEW' }
  await saveCategoryChoice(input.categoryId, input.site, choice)
  return choice
}
