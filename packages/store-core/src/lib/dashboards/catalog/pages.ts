import type { Cube, Measure } from './types'
import { catalogPageCubes, catalogPageMeasures } from './pages-catalog'
import { customerPageCubes, customerPageMeasures } from './pages-customers'
import { moneyPageCubes, moneyPageMeasures } from './pages-money'
import { opsPageMeasures } from './pages-ops'
import { orderPageCubes, orderPageMeasures } from './pages-orders'
import { stockPageCubes, stockPageMeasures } from './pages-stock'

// Values the admin pages show that the other parts of the catalog had not counted yet; each says the same as its page.

export const pageCubes: Cube[] = [...orderPageCubes, ...catalogPageCubes, ...stockPageCubes, ...customerPageCubes, ...moneyPageCubes]

export const pageMeasures: Measure[] = [...orderPageMeasures, ...catalogPageMeasures, ...stockPageMeasures, ...customerPageMeasures, ...moneyPageMeasures, ...opsPageMeasures]
