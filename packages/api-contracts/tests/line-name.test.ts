import { describe, expect, it } from 'vitest'
import { optionsNotInName } from '../src/line-name'

const left = (product_name: string | null, variant_name: string | null, sub_variant_name?: string) =>
  optionsNotInName({ product_name, variant_name, sub_variant_name })

describe('optionsNotInName', () => {
  it('leaves out the option the name was saved with, by the staff or by the shop', () => {
    expect(left('Coffee — 250 g', '250 g')).toEqual([])
    expect(left('Coffee - 250 g ', ' 250 g')).toEqual([])
    expect(left('Tape — Red — 10 mm', 'Red', '10 mm')).toEqual([])
  })

  it('knows two levels kept as one option', () => {
    expect(left('Tape - Red - 10 mm', 'Red / 10 mm')).toEqual([])
    expect(left('Tape - Red - 10 mm', 'Red / 10 mm', '10 mm')).toEqual([])
  })

  it('names what the name lacks', () => {
    expect(left('Coffee', '250 g')).toEqual(['250 g'])
    expect(left('Coffee — 250 g', '500 g')).toEqual(['500 g'])
    expect(left('Tape — Red', 'Red', '10 mm')).toEqual(['10 mm'])
    expect(left('Tape — 10 mm', 'Red', '10 mm')).toEqual(['Red'])
    expect(left('Coffee 250 g', '250 g')).toEqual(['250 g'])
  })

  it('takes a list of options in the name for no choice', () => {
    expect(left('Tape - 1 in / 2 in', '2 in')).toEqual(['2 in'])
    expect(left('Tape (Red / Blue)', 'Blue')).toEqual(['Blue'])
  })

  it('goes without a name or an option', () => {
    expect(left(null, 'Red')).toEqual(['Red'])
    expect(left('Coffee', null)).toEqual([])
    expect(left('', '  ')).toEqual([])
  })
})
