import { CATALOG_DEFS } from './catalog'
import { CUSTOMERS_DEFS } from './customers'
import { MARKETING_DEFS } from './marketing'
import { MONEY_DEFS } from './money'
import { OPS_DEFS } from './ops'
import { ORDERS_DEFS } from './orders'
import { isNumberDef, type AreaDefs, type CardDef, type NumberDef } from './types'

export { isNumberDef, type AreaDefs, type CardDef, type NumberDef, type PageOnly } from './types'

/** Every page number's definition, by area and card. */
export const CARD_DEFS: AreaDefs = { ...ORDERS_DEFS, ...CATALOG_DEFS, ...CUSTOMERS_DEFS, ...MONEY_DEFS, ...MARKETING_DEFS, ...OPS_DEFS }

export const cardDef = (area: string, id: string): CardDef | undefined => CARD_DEFS[area]?.[id]

/** The number a card of the page is, when it is one of the catalog. */
export const numberDef = (area: string, id: string): NumberDef | undefined => {
  const d = cardDef(area, id)
  return isNumberDef(d) ? d : undefined
}
