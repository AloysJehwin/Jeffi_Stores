import { describe, it, expect } from 'vitest'
import {
  applyMailTheme,
  isolateLtrValues,
  mailShell,
  mirrorCss,
  mirrorMail,
  readsRightToLeft,
  rightToLeftMail,
  type MailShellOptions,
} from '../src/index.ts'

describe('mirrorCss', () => {
  it.each([
    ['text-align:left', 'text-align:right'],
    ['text-align: right !important', 'text-align: left !important'],
    ['float:right;clear:left', 'float:left;clear:right'],
    ['margin-left:8px', 'margin-right:8px'],
    ['padding-right:12px;padding-left:18px', 'padding-left:12px;padding-right:18px'],
    ['border-left: 4px solid #2563eb', 'border-right: 4px solid #2563eb'],
    ['border-left-color:#ffffff', 'border-right-color:#ffffff'],
    ['left:0;right:10px', 'right:0;left:10px'],
    ['padding:4px 14px 4px 0', 'padding:4px 0 4px 14px'],
    ['margin:1px 2px 3px 4px', 'margin:1px 4px 3px 2px'],
    ['border-width:1px 2px 3px 4px', 'border-width:1px 4px 3px 2px'],
    ['border-color: red rgb(1, 2, 3) blue green', 'border-color: red green blue rgb(1, 2, 3)'],
    ['border-radius:10px 0 0 0', 'border-radius:0 10px 0 0'],
    ['border-radius:1px 2px', 'border-radius:2px 1px'],
    ['border-top-left-radius:4px;border-bottom-right-radius:2px', 'border-top-right-radius:4px;border-bottom-left-radius:2px'],
    ['.info { border-left: 4px solid #2563eb; text-align: left; }', '.info { border-right: 4px solid #2563eb; text-align: right; }'],
    ['@media (max-width: 480px) { .b { float: left } }', '@media (max-width: 480px) { .b { float: right } }'],
  ])('%s', (css, mirrored) => {
    expect(mirrorCss(css)).toBe(mirrored)
    expect(mirrorCss(mirrored)).toBe(css)
  })

  it('spells a three-value radius out in four', () => {
    expect(mirrorCss('border-radius:1px 2px 3px')).toBe('border-radius:2px 1px 2px 3px')
  })

  it.each([
    'margin: 0 auto',
    'margin: 8px 0 0 0',
    'padding: 10px 20px',
    'border-radius: 8px',
    'color:#ff0000;background:url(https://x.test/left.png)',
    "font-family:'Segoe UI', Roboto, sans-serif",
    'a:hover { color: red }',
    'text-align:center',
  ])('leaves %s as it is', css => {
    expect(mirrorCss(css)).toBe(css)
  })
})

describe('mirrorMail', () => {
  it('swaps styles and align attributes, never words, URLs or colours', () => {
    const html = '<style>.a{margin-left:4px}</style><table><tr><td align="right" style="text-align:right;color:#f00">€1</td>'
      + "<td align=left style='padding-left:2px'>left and right stay</td></tr></table><a href=\"https://x.test/left?right=1\">left</a>"
    expect(mirrorMail(html)).toBe('<style>.a{margin-right:4px}</style><table><tr><td align="left" style="text-align:left;color:#f00">€1</td>'
      + "<td align=right style='padding-right:2px'>left and right stay</td></tr></table><a href=\"https://x.test/left?right=1\">left</a>")
  })
})

describe('isolateLtrValues', () => {
  it.each([
    ['رقم الطلب INV/DE/9 بقيمة €42.00.', 'رقم الطلب <span dir="ltr">INV/DE/9</span> بقيمة <span dir="ltr">€42.00</span>.'],
    ['الهاتف +49 30 1234567', 'الهاتف <span dir="ltr">+49 30 1234567</span>'],
    ['راسلنا: help@shop.test', 'راسلنا: <span dir="ltr">help@shop.test</span>'],
    ['التتبع https://shop.test/t?id=7&amp;x=1 الآن', 'التتبع <span dir="ltr">https://shop.test/t?id=7&amp;x=1</span> الآن'],
    ['IBAN DE89 3704 0044 0532 0130 00', '<span dir="ltr">IBAN DE89 3704 0044 0532 0130 00</span>'],
    ['المجموع (12,50 €)', 'المجموع (<span dir="ltr">12,50 €</span>)'],
  ])('%s', (text, out) => {
    expect(isolateLtrValues(`<body><p>${text}</p></body>`)).toBe(`<body><p>${out}</p></body>`)
  })

  it.each([
    'الكمية 2',
    '&#1605;&#1585;&#1581;&#1576;&#1575; &amp; &#39;',
    'شكراً لك',
  ])('leaves %s as it is', text => {
    expect(isolateLtrValues(`<body><p>${text}</p></body>`)).toBe(`<body><p>${text}</p></body>`)
  })

  it('touches neither the head, nor tags, nor style blocks', () => {
    const html = '<head><title>INV 12</title><style>.a{width:600px}</style></head><body><a href="https://x.test/1" style="padding:4px 2px">رقم 12-34</a><style>.b{margin:1px}</style></body>'
    expect(isolateLtrValues(html)).toBe(html.replace('رقم 12-34', 'رقم <span dir="ltr">12-34</span>'))
  })
})

describe('a right-to-left mail', () => {
  const arabic: MailShellOptions = { brand: 'متجر', lang: 'ar', title: 'تم تأكيد طلبك', content: '<p>رقم الطلب INV/9 والمبلغ €42.00</p>' }

  it('is one whose words are in that script, not one with a name in it', () => {
    expect(readsRightToLeft('<p>شكراً لطلبك</p>')).toBe(true)
    expect(readsRightToLeft('<p>Thank you for your order, محمد</p>')).toBe(false)
    expect(readsRightToLeft('<style>.x{}</style><p>Hello</p>')).toBe(false)
  })

  it('is mirrored once, with dir on <html> and its values left to right', () => {
    const html = mailShell(arabic)
    expect(html).toContain('<html lang="ar" dir="rtl">')
    expect(html).toContain('border-right: 4px solid #2563eb')
    expect(html).not.toContain('border-left: 4px')
    expect(html).toContain('<span dir="ltr">INV/9</span>')
    expect(html).toContain('<span dir="ltr">€42.00</span>')
    expect(html.match(/<!--mail-rtl-->/g)).toHaveLength(1)
    expect(rightToLeftMail(html)).toBe(html)
  })

  it('stays a right-to-left mail with long product names or a shop\'s own terms in another language in it', () => {
    const items = '<tr><td>Professional Cordless Impact Drill with two Batteries and Case</td></tr>'.repeat(8)
    expect(mailShell({ ...arabic, content: `${arabic.content}<table>${items}</table>` })).toContain('dir="rtl"')
    expect(mailShell({ ...arabic, title: 'Werkmeister Handwerkzeuge Berlin GmbH' })).toContain('dir="rtl"')
  })

  it("gets the store's accent on its mirrored border at send time", () => {
    const out = applyMailTheme(mailShell(arabic), { accent: '#112233' })
    expect(out).toContain('.info{border-right-color:#112233 !important}')
    expect(applyMailTheme(mailShell({ ...arabic, lang: 'en', brand: 'Acme', title: 'Done', content: '<p>Hi</p>' }), { accent: '#112233' }))
      .toContain('.info{border-left-color:#112233 !important}')
  })
})

describe('mails in left-to-right languages', () => {
  const english: MailShellOptions = { brand: 'Acme', title: 'Order 42', content: '<p>Total ₹1,234.00 for INV/42</p><table><tr><td style="text-align:right;padding-left:8px">₹1</td></tr></table>' }

  it('stay byte for byte as they were: English, Hindi, and Arabic readers of an English mail', () => {
    const plain = mailShell(english)
    expect(plain).not.toContain('dir=')
    expect(plain).not.toContain('mail-rtl')
    expect(plain).toContain('text-align:right;padding-left:8px')
    expect(plain).toContain('border-left: 4px solid #2563eb')
    expect(mailShell({ ...english, lang: 'en' })).toBe(plain)
    expect(mailShell({ ...english, lang: 'ar' })).toBe(plain)
    const hindi = { ...english, lang: 'hi', content: `<p>कुल ₹1,234.00</p>${english.content}` }
    expect(mailShell(hindi)).toBe(mailShell({ ...hindi, lang: undefined }).replace('<html>', '<html lang="hi">'))
  })
})
