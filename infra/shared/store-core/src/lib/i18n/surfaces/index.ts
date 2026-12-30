// One file per app, so work on one surface never touches another's list.
import type { AppName } from '@/lib/service-routing'
import { admin } from './admin'
import { business } from './business'
import { controller } from './controller'
import { showcase } from './showcase'
import { storefront } from './storefront'
import type { Surface } from './types'

export type IntlApp = AppName | 'showcase'
export type { Surface }

export const SURFACES: Record<IntlApp, Surface> = { storefront, admin, business, controller, showcase }

/** The app this process is; the storefront outside a Next build (tests). */
export function intlApp(value: string | undefined = process.env.JEFFI_APP): IntlApp {
  return value && value in SURFACES ? (value as IntlApp) : 'storefront'
}
