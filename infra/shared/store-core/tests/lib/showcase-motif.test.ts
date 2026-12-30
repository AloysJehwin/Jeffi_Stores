import { describe, it, expect } from 'vitest'
import { motifFor } from '@/lib/showcase/motif'
import { fitColumns } from '@/components/visitor/site/code/common/tiles'
import { CODE_ICONS } from '@/components/visitor/site/code/common/icons'

// A Showcase's picture place without a picture shows the trade's drawn sign; its lists leave no half-empty row.

describe('motifFor', () => {
  it('reads the trade from the profession, then the name, then the services', () => {
    expect(motifFor({ name: 'Lens & Light', profession: 'Wedding photographer' })[0]).toBe('camera')
    expect(motifFor({ name: 'Green Leaf Plant Nursery' })[0]).toBe('sprout')
    expect(motifFor({ name: 'Sri Ganesh' }, { services: [{ title: 'Bridal makeup' }] })[0]).toBe('scissors')
    expect(motifFor({ name: 'Sri Ganesh', profession: 'Two wheeler service' })[0]).toBe('bike')
  })

  it('falls back to a general set, also for a trade written in another script', () => {
    expect(motifFor({ name: 'Latte' })).toEqual(['sparkles', 'heart', 'sun'])
    expect(motifFor({ name: 'முருகன் ஸ்டோர்ஸ்', profession: 'புகைப்படக் கலைஞர்' })).toEqual(['sparkles', 'heart', 'sun'])
  })

  it('names only signs the pages can draw, and never a star (it reads as a rating)', () => {
    const names = ['photographer', 'bakery', 'cafe', 'restaurant', 'salon', 'tailor', 'jewellers', 'yoga', 'gym', 'clinic', 'tuition', 'furniture', 'mobiles', 'nursery', 'grocery', 'events', 'plumber', 'electrician', 'ac repair', 'painter', 'cleaning', 'construction', 'real estate', 'lawyer', 'accountant', 'architect', 'travels', 'courier', 'pets', 'books', 'printing', 'gifts', 'music', 'hardware', 'water purifier', 'watches', 'daycare', 'car', 'bike']
    for (const n of names) for (const m of motifFor({ name: 'X', profession: n })) {
      expect(CODE_ICONS[m], `${n}: ${m}`).toBeDefined()
      expect(m).not.toMatch(/star/)
    }
  })
})

describe('fitColumns', () => {
  it('gives a grid with more columns than items as many columns as items, at every width', () => {
    expect(fitColumns('mt-8 grid grid-cols-2 gap-4 md:grid-cols-4', 1)).toBe('mt-8 grid grid-cols-1 gap-4 md:grid-cols-1')
    expect(fitColumns('grid sm:grid-cols-2 lg:grid-cols-3', 2)).toBe('grid sm:grid-cols-2 lg:grid-cols-2')
  })

  it('leaves full rows, other layouts and long lists alone', () => {
    expect(fitColumns('grid grid-cols-1 md:grid-cols-3', 3)).toBe('grid grid-cols-1 md:grid-cols-3')
    expect(fitColumns('flex flex-wrap gap-3', 1)).toBe('flex flex-wrap gap-3')
    expect(fitColumns('grid md:grid-cols-6', 4)).toBe('grid md:grid-cols-6')
    expect(fitColumns('grid grid-cols-[1fr_2fr]', 1)).toBe('grid grid-cols-[1fr_2fr]')
  })
})
