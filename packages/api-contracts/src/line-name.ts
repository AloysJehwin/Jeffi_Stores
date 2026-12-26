// A line's name and its option, once: shared by the web apps and the documents. The name is saved with the option
// ("Coffee — 250 g" by the staff's forms, "Coffee - 250 g" by the shop) and the option beside it ("Red / 10 mm" for two levels).

export interface LineNames {
  product_name?: string | null
  variant_name?: string | null
  sub_variant_name?: string | null
}

// Every separator is as long as the next, so a name keeps its length.
const plain = (s: string) => s.replace(/ [—-] /g, ' / ')

const endsWith = (name: string, option: string) => plain(name).endsWith(plain(option)) && / [—-] $/.test(name.slice(0, -option.length))

/** The options a line's name doesn't end with yet. A name that lists them ("Tape 1 in / 2 in") doesn't say which one was sold. */
export function optionsNotInName({ product_name, variant_name, sub_variant_name }: LineNames): string[] {
  const name = (product_name ?? '').trim()
  const options = [variant_name, sub_variant_name].map(o => (o ?? '').trim()).filter(Boolean)
  return options.filter((option, i) => !endsWith(name, option) && !endsWith(name, options.slice(i).join(' / ')))
}
