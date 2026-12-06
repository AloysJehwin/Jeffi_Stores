// Hermes may ship without Intl.PluralRules, which ICU `plural` needs. CLDR cardinal rules for the nine languages only.
const ZERO_IS_ONE = ['hi', 'bn', 'gu', 'kn']

if (typeof Intl !== 'undefined' && typeof Intl.PluralRules !== 'function') {
  class PluralRules {
    private readonly lang: string
    constructor(locales?: string | string[]) {
      this.lang = String((Array.isArray(locales) ? locales[0] : locales) || 'en').split(/[-_]/)[0]
    }
    static supportedLocalesOf(locales: string | string[]) {
      return ([] as string[]).concat(locales)
    }
    select(value: number): Intl.LDMLPluralRule {
      const n = Math.abs(Number(value))
      return n === 1 || (n < 1 && ZERO_IS_ONE.includes(this.lang)) ? 'one' : 'other'
    }
    resolvedOptions() {
      return { locale: this.lang, type: 'cardinal', pluralCategories: ['one', 'other'] }
    }
  }
  ;(Intl as unknown as { PluralRules: unknown }).PluralRules = PluralRules
}
