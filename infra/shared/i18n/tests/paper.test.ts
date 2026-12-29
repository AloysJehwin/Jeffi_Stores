import { describe, it, expect } from 'vitest'
import { addressLine, amountFormat, countryName, numberLocale, paperMoney, paperPercent, quantityFormat, withCountry } from '../src'

const NB = '\u00a0'

describe("a paper's figures in its language", () => {
  it('are its own abroad; an Indian store keeps the marks it always printed', () => {
    expect(numberLocale('de', 'DE')).toBe('de')
    expect(numberLocale('ta', 'IN')).toBe('en')
    expect(amountFormat('EUR', 'de')(1129)).toBe('1.129,00')
    expect(quantityFormat('EUR', 'de')(2.5)).toBe('2,5')
    expect(paperPercent(8.333, 2, 'de')).toBe(`8,33${NB}%`)
    expect(paperPercent(10, 1, 'de')).toBe(`10${NB}%`)
    expect(paperPercent(8.333, 2)).toBe('8.33%')
    expect(paperPercent(10, 1)).toBe('10.0%')
  })

  it('stand with the currency as the shop there writes it, and with its code where a PDF has no such sign', () => {
    expect(paperMoney('EUR', 'EUR', 'de')(1129)).toBe(`1.129,00${NB}€`)
    expect(paperMoney('EUR', 'EUR')(1129)).toBe('EUR 1,129.00')
    expect(paperMoney('INR', 'Rs.', 'hi')(123456)).toBe('Rs. 1,23,456.00')
    expect(paperMoney('KRW', 'KRW', 'de')(1234.5)).toBe(`1.235${NB}KRW`)
    expect(paperMoney('ILS', 'ILS', 'fr')(12)).toBe(`12,00${NB}ILS`)
  })
})

describe('the country on a paper', () => {
  it('is named in the language of the paper, English without one', () => {
    expect(countryName('DE', 'de')).toBe('Deutschland')
    expect(countryName('DE')).toBe('Germany')
    expect(countryName('QX', 'de')).toBe('QX')
  })

  it('closes an address abroad once, also one saved with its English name', () => {
    expect(withCountry(['Hauptstraße 5', '10115 Berlin'], 'DE', 'de')).toEqual(['Hauptstraße 5', '10115 Berlin', 'Deutschland'])
    expect(withCountry(['Hauptstraße 5', '10115 Berlin', 'Germany'], 'DE', 'de')).toEqual(['Hauptstraße 5', '10115 Berlin', 'Deutschland'])
    // A German address on an English paper keeps the name it was typed with.
    expect(withCountry(['10115 Berlin', 'Deutschland'], 'DE')).toEqual(['10115 Berlin', 'Deutschland'])
    expect(addressLine('Hauptstraße 5, 10115 Berlin', 'DE', 'de')).toBe('Hauptstraße 5, 10115 Berlin, Deutschland')
    expect(addressLine('Hauptstraße 5, 10115 Berlin, Germany', 'DE', 'de')).toBe('Hauptstraße 5, 10115 Berlin, Deutschland')
    expect(addressLine('Hauptstraße 5, 10115 Berlin, Germany', 'DE')).toBe('Hauptstraße 5, 10115 Berlin, Germany')
    expect(addressLine('Station Road,Raipur ', 'IN', 'hi')).toBe('Station Road,Raipur ')
  })
})
