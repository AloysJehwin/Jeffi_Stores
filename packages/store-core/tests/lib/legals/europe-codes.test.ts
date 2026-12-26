import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { COUNTRIES, countryInfo } from '@jeffi/i18n'
import { isEuMember, isEuropeanStore } from '@/lib/legals/europe'

// lib/legals/europe keeps its own list of codes, so the footer doesn't bring the country table into every shop page.
// This keeps that list equal to the table's.

const OUTSIDE_EU = ['GB', 'IS', 'LI', 'NO']
const codes = Object.keys(COUNTRIES)

describe('the European codes in lib/legals/europe', () => {
  it('match countryInfo(code).eu for every country in the table', () => {
    expect(codes.filter(code => isEuMember(code) !== !!countryInfo(code)?.eu)).toEqual([])
  })

  it('add the EEA states outside the EU and the UK, and nothing else', () => {
    expect(codes.filter(code => isEuropeanStore(code) !== (!!countryInfo(code)?.eu || OUTSIDE_EU.includes(code)))).toEqual([])
    for (const code of OUTSIDE_EU) expect(countryInfo(code)).toMatchObject({ eu: false })
  })

  it('count the 27 members and 31 countries in all', () => {
    expect(codes.filter(code => isEuMember(code))).toHaveLength(27)
    expect(codes.filter(code => isEuropeanStore(code))).toHaveLength(31)
  })

  it('come without an import from @jeffi/i18n', () => {
    const src = readFileSync(join(__dirname, '..', '..', '..', 'src', 'lib', 'legals', 'europe.ts'), 'utf8')
    expect(src).not.toMatch(/from\s+['"]@jeffi\/i18n|import\(\s*['"]@jeffi\/i18n/)
  })
})
