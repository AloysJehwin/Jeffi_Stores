export type TourPlacement = 'top' | 'bottom' | 'left' | 'right' | 'auto'

export interface TourStep {
  /** Value of the element's data-tour attribute. Omitted = a centred intro card. */
  target?: string
  /** Key in the admin.tours namespace, e.g. 'orders.2.title'. */
  title: string
  /** Key in the admin.tours namespace, e.g. 'orders.2.body'. */
  body: string
  placement?: TourPlacement
  /** false = skipped on phones (<640px). */
  mobile?: boolean
  /** Skipped by a store outside India. */
  indiaOnly?: true
}

export interface AdminTour {
  /** Stable id, also the key prefix in admin.tours.json and the row key in admin_tour_progress (max 64). */
  id: string
  /** Path under /admin: a string matches exactly (and its trailing-slash form); a RegExp tests the whole path. */
  match: string | RegExp
  /** Bump when the page changes enough that finished tours should show again. Starts at 1. */
  version: number
  /** Admin scope needed to see this tour; tours for pages an admin cannot open never start. */
  scope?: string
  steps: TourStep[]
}

export type TourStatus = 'completed' | 'dismissed'
export type TourProgress = Record<string, { version: number; status: TourStatus }>

/** tour_id that means "stop starting tours automatically for me". */
export const ALL_TOURS = '*'
