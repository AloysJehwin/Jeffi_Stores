import { describe, it, expect } from 'vitest'
import { wishOnly } from '@controller/lib/outreach/agent/wish'

describe('wishOnly: the order for the site, apart from any remark', () => {
  it.each([
    ['The owner approved the preview and asked for more photos of the sweets to be added.', 'Add more photos of the sweets', 'The owner approved the preview'],
    ['They liked it, but want the colours to be changed to green', 'Change the colours to green', 'They liked it'],
    ['Owner asked us to add the Sunday timings', 'Add the Sunday timings', ''],
    ['The owner is happy with the preview.', '', 'The owner is happy with the preview'],
    ['Make the logo bigger', 'Make the logo bigger', ''],
    ['Use the tagline "Fresh every morning"', 'Use the tagline "Fresh every morning"', ''],
  ])('%s', (given, wish, note) => {
    expect(wishOnly(given)).toEqual({ wish, note })
  })
})
