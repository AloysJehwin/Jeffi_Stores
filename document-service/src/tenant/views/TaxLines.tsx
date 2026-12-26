import type { PaperTax } from '@jeffi/gst'
import { taxLineName } from '@jeffi/i18n'
import type { DocText } from '../../lib/doc-text'

/** The tax rows of an online paper abroad: above the total where it came on top, below it where the prices hold it. */
export default function TaxLines({ tax, net, text, money }: { tax: PaperTax; net: number; text: DocText; money: (n: unknown) => string }) {
  return (
    <>
      <div className="flex justify-between px-4 py-2 text-gray-500">
        <span>{text.t('paperTax.net')}</span>
        <span>{money(net)}</span>
      </div>
      {tax.lines.map(l => (
        <div key={`${l.name} ${l.rate}`} className="flex justify-between px-4 py-2 text-gray-500">
          <span>{tax.included ? text.t('paperTax.including', { tax: taxLineName(l, text.locale) }) : taxLineName(l, text.locale)}</span>
          <span>{money(l.amount)}</span>
        </div>
      ))}
    </>
  )
}
