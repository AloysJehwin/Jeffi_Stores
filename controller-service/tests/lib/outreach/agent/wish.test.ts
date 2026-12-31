import { describe, it, expect } from 'vitest'
import { wishOnly } from '@controller/lib/outreach/agent/wish'

describe('wishOnly: a bare approval moved out, every wish left as written', () => {
  it.each([
    ['The owner approved the preview and asked for more photos of the sweets to be added.', 'asked for more photos of the sweets to be added.', 'The owner approved the preview'],
    ['They liked it, but want the colours changed to green', 'want the colours changed to green', 'They liked it'],
    ['The owner is happy with the preview.', '', 'The owner is happy with the preview'],
    ['Make the logo bigger', 'Make the logo bigger', ''],
  ])('%s', (given, wish, note) => {
    expect(wishOnly(given)).toEqual({ wish, note })
  })

  // Wishes a wrong cut turned around or lost (second reading), and others that say not, no, never, without, except, only if.
  it.each([
    'Phone number should not be shown',
    'No photos to be shown',
    'He confirmed the address is 14 Main Road',
    'Client is happy with everything except the photo of the dosa',
    'They approved the site with the change of phone number to the shop line',
    'Owner likes red and gold colours',
    'Do not show the opening hours',
    'The owner approved the preview but does not want the address shown',
    'No prices on the page',
    'Never show my mobile number',
    'Show the gallery without the old photos',
    'Use all the photos except the blurry one',
    'Add the Sunday timings only if there is space',
    'They liked the design but not the colours',
    'She is happy with it, but the menu should not have prices',
    'Remove nothing from the services list',
    'The owner approved the preview, and the logo must not change',
    "Don't put the map on the page",
  ])('left whole: %s', given => {
    expect(wishOnly(given)).toEqual({ wish: given, note: '' })
  })
})
