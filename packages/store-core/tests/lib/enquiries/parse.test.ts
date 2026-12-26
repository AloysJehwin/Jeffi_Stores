import { describe, expect, it } from 'vitest'
import { cleanText, parseIndiamart, parseJustdial, parseTradeindia, phoneKey, quantityIn } from '@/lib/enquiries/parse'
import { indiamartTime, istDay, istMidnight, nextDay, parseIst } from '@/lib/enquiries/ist'

const NOW = new Date('2026-12-26T06:00:00Z')

// The fields IndiaMART documents for its pull; the push carries the same and SUBJECT, SENDER_PHONE, SENDER_PHONE_ALT.
const INDIAMART = {
  UNIQUE_QUERY_ID: '2012487827',
  QUERY_TYPE: 'W',
  QUERY_TIME: '2021-12-08 12:47:25',
  SENDER_NAME: 'Test Buyer',
  SENDER_MOBILE: '+91-9999999999',
  SENDER_EMAIL: 'buyer@example.com',
  SENDER_COMPANY: 'Example Works',
  SENDER_ADDRESS: 'Plot 4, Sector 63, Noida, Uttar Pradesh, 201301',
  SENDER_CITY: 'Noida',
  SENDER_STATE: 'Uttar Pradesh',
  SENDER_PINCODE: '201301',
  SENDER_COUNTRY_ISO: 'IN',
  SENDER_MOBILE_ALT: null,
  SENDER_EMAIL_ALT: 'purchase@example.com',
  QUERY_PRODUCT_NAME: 'Angle Grinder',
  QUERY_MESSAGE: 'I want to buy Angle Grinder.<br>Quantity : 25 Piece\r\n\tKindly send price &amp; delivery time.',
  QUERY_MCAT_NAME: 'Angle Grinders',
  CALL_DURATION: '',
  RECEIVER_MOBILE: '',
}

describe('an IndiaMART enquiry', () => {
  it('reads every documented field, the time as Indian time', () => {
    const e = parseIndiamart(INDIAMART, NOW)
    expect(e).toMatchObject({
      externalId: '2012487827',
      kind: 'message',
      buyerName: 'Test Buyer',
      buyerCompany: 'Example Works',
      buyerPhone: '+91-9999999999',
      buyerPhoneAlt: null,
      buyerEmail: 'buyer@example.com',
      buyerEmailAlt: 'purchase@example.com',
      buyerCity: 'Noida',
      buyerState: 'Uttar Pradesh',
      buyerPincode: '201301',
      buyerCountry: 'IN',
      productName: 'Angle Grinder',
      categoryName: 'Angle Grinders',
      quantity: '25 Piece',
      callSeconds: null,
    })
    expect(e.receivedAt.toISOString()).toBe('2021-12-08T07:17:25.000Z')
    expect(e.message).toBe('I want to buy Angle Grinder.\nQuantity : 25 Piece\nKindly send price & delivery time.')
    expect(e.raw).toBe(INDIAMART)
  })

  it.each([
    ['W', 'message'],
    ['B', 'buy_lead'],
    ['P', 'call'],
    ['BIZ', 'catalogue'],
    ['WA', 'whatsapp'],
    ['NEW-ONE', 'message'],
  ])('type %s is a %s', (type, kind) => expect(parseIndiamart({ ...INDIAMART, QUERY_TYPE: type }, NOW).kind).toBe(kind))

  it('takes the push fields, a call and the filler name for what they are', () => {
    const e = parseIndiamart(
      { UNIQUE_QUERY_ID: 77, QUERY_TYPE: 'P', QUERY_TIME: '2026-12-26 09:05:00', SENDER_NAME: 'IndiaMART Buyer', SENDER_PHONE: '0120-4567890', SENDER_COUNTRY_ISO: 'IN', CALL_DURATION: '95', SUBJECT: 'Requirement for Welding Machine' },
      NOW
    )
    expect(e).toMatchObject({ externalId: '77', kind: 'call', buyerName: null, buyerPhone: '0120-4567890', callSeconds: 95, subject: 'Requirement for Welding Machine', message: null, productName: null })
  })

  it('keeps one without a time or a number', () => {
    const e = parseIndiamart({ SENDER_NAME: 'A', QUERY_TIME: 'soon' }, NOW)
    expect(e.receivedAt).toBe(NOW)
    expect(e.externalId).toMatch(/^raw-[0-9a-f]{40}$/)
    expect(parseIndiamart({ SENDER_NAME: 'A', QUERY_TIME: 'soon' }).externalId).toBe(e.externalId)
  })
})

describe('a TradeIndia enquiry', () => {
  it('reads the fields the connectors know, date and time apart', () => {
    const e = parseTradeindia(
      {
        rfi_id: 'A-31415',
        sender_name: 'Test Buyer',
        sender_co: 'Example Works',
        sender_email: 'buyer@example.com',
        sender_mobile: '+919999999999',
        sender_other_mobiles: '8888888888',
        address: '12 Mill Road',
        sender_city: 'Pune',
        sender_state: 'Maharashtra',
        sender_country: 'India',
        product_id: '991',
        product_name: 'Hydraulic Pallet Truck',
        subject: 'Enquiry for Hydraulic Pallet Truck',
        message: '<p>Please quote for 2 trucks.</p><b>Qty:</b> 2',
        generated_date: '21 February 2025',
        generated_time: '16:03:12',
      },
      NOW
    )
    expect(e).toMatchObject({ externalId: 'A-31415', buyerPhone: '+919999999999', buyerPhoneAlt: '8888888888', buyerCity: 'Pune', productName: 'Hydraulic Pallet Truck', message: 'Please quote for 2 trucks.\nQty: 2', quantity: '2' })
    expect(e.receivedAt.toISOString()).toBe('2025-02-21T10:33:12.000Z')
  })
})

describe('a JustDial enquiry', () => {
  const lead = { leadid: 'JD1001', leadtype: 'category', prefix: 'Mr', name: 'Test Buyer', mobile: '9999999999', email: 'buyer@example.com', date: '2026-12-22', time: '14:05:09', category: 'Pallet Truck Dealers', city: 'Noida', area: 'Sector 63' }

  it('reads the call as the write-ups show it', () => {
    const e = parseJustdial(lead, NOW)
    expect(e).toMatchObject({ externalId: 'JD1001', buyerName: 'Mr Test Buyer', buyerPhone: '9999999999', buyerAddress: 'Sector 63', buyerCity: 'Noida', categoryName: 'Pallet Truck Dealers', productName: null, doNotCall: false })
    expect(e.receivedAt.toISOString()).toBe('2026-12-22T08:35:09.000Z')
  })

  it('marks the number shown when it is on a do-not-call list', () => {
    expect(parseJustdial({ ...lead, dncmobile: '1' }, NOW).doNotCall).toBe(true)
    expect(parseJustdial({ ...lead, dncphone: '1' }, NOW).doNotCall).toBe(false)
    expect(parseJustdial({ ...lead, mobile: '', phone: '0120-4567890', dncphone: '1' }, NOW)).toMatchObject({ buyerPhone: '0120-4567890', doNotCall: true })
  })
})

describe('Indian time', () => {
  it('writes a request in both ways IndiaMART prints it', () => {
    const at = new Date('2022-01-01T11:00:00Z')
    expect(indiamartTime(at, 'digits')).toBe('01-01-202216:30:00')
    expect(indiamartTime(at, 'month')).toBe('01-Jan-202216:30:00')
  })

  it.each([
    ['01-01-202216:30:00', '2022-01-01T11:00:00.000Z'],
    ['01-Jan-202209:00:00', '2022-01-01T03:30:00.000Z'],
    ['01-Jan-2022', '2021-12-31T18:30:00.000Z'],
    ['2021-12-08 12:47:25', '2021-12-08T07:17:25.000Z'],
    ['8 December 2021 12:47 PM', '2021-12-08T07:17:00.000Z'],
    ['8 Dec 2021 12:47 AM', '2021-12-07T19:17:00.000Z'],
  ])('reads %s', (text, iso) => expect(parseIst(text)?.toISOString()).toBe(iso))

  it.each(['', 'yesterday', '2021-13-08', '31-02-2022', '2021-12-08 27:00:00', '01-Foo-2022', null, 12])('takes %s for no time', v => expect(parseIst(v)).toBeNull())

  it('counts days by the Indian calendar', () => {
    expect(istDay(new Date('2026-12-25T18:29:59Z'))).toBe('2026-12-25')
    expect(istDay(new Date('2026-12-25T18:30:00Z'))).toBe('2026-12-26')
    expect(nextDay('2026-12-31')).toBe('2027-01-01')
    expect(istMidnight('2026-12-26').toISOString()).toBe('2026-12-25T18:30:00.000Z')
  })
})

describe('text of a site', () => {
  it('loses tags, entities and stray space, never a comparison', () => {
    expect(cleanText('<div>Bore &lt; 20mm</div><script>x</script>&#8377; 500&nbsp;each\u0000')).toBe('Bore < 20mm\nx₹ 500 each')
    expect(cleanText('size 3 < 4 and 5 > 2')).toBe('size 3 < 4 and 5 > 2')
    expect(cleanText('  <br><br/> ')).toBeNull()
    expect(cleanText({ a: 1 })).toBeNull()
  })

  it('finds the quantity a message names', () => {
    expect(quantityIn('Need drills\nQuantity: 10 pieces\nPune')).toBe('10 pieces')
    expect(quantityIn('Approx order quantity - 3 kg, urgent')).toBe('3 kg')
    expect(quantityIn('Good quantity needed')).toBeNull()
    expect(quantityIn('Quantity: as discussed')).toBeNull()
  })

  it('compares phones by their last ten digits', () => {
    expect(phoneKey('+91-99999 99999')).toBe('9999999999')
    expect(phoneKey('12345')).toBeNull()
  })
})
