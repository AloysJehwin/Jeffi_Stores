// Every series file, keyed by its name. An entry's fields are described in ../SCHEMA.md.
import features from './features.mjs'
import features2 from './features-2.mjs'
import features3 from './features-3.mjs'
import features4 from './features-4.mjs'
import steps from './steps.mjs'
import business from './business.mjs'
import business2 from './business-2.mjs'
import india from './india.mjs'
import india2 from './india-2.mjs'
import myths from './myths.mjs'
import beforeAfter from './before-after.mjs'
import tips from './tips.mjs'
import festive from './festive.mjs'
import platform from './platform.mjs'

export const SERIES = {
  features,
  'features-2': features2,
  'features-3': features3,
  'features-4': features4,
  steps,
  business,
  'business-2': business2,
  india,
  'india-2': india2,
  myths,
  'before-after': beforeAfter,
  tips,
  festive,
  platform,
}
