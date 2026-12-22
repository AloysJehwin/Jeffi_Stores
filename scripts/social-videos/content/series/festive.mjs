// Festive season: getting the store ready for the busy weeks. Coupon codes are examples.
export default [
  {
    id: 'festive-diwali-ready',
    batch: 1,
    series: 'festive',
    title: 'Get your store ready for Diwali orders',
    template: 'festive',
    theme: 'band',
    eyebrow: 'Diwali prep',
    hook: 'Diwali orders are coming. *Ready?*',
    beats: [
      { text: 'A festive coupon with limits and dates', icon: 'ticket-percent' },
      { text: 'Bank offers on your product pages', icon: 'badge-percent' },
      { text: 'WhatsApp and email journeys to past buyers', icon: 'megaphone' },
      { text: 'Reorder before stock runs out', icon: 'clipboard-list' },
    ],
    data: { motif: 'diyas', coupon: { code: 'DIWALI10', line: '10% off, minimum cart ₹999, once per customer' } },
    caption: 'Set a festive coupon with a minimum cart, usage limits and dates, show bank offers on product pages, reach past buyers on WhatsApp and email, and reorder in time.',
    captionHi: 'दिवाली की तैयारी: लिमिट और तारीख़ वाले कूपन, प्रोडक्ट पेज पर बैंक ऑफ़र, पुराने ग्राहकों को WhatsApp और ईमेल, और समय पर रीऑर्डर।',
    hashtags: ['#Diwali', '#DiwaliSale', '#FestiveSeason'],
    facts: ['cpn.coupons', 'pay.offers', 'mkt.campaigns', 'inv.reorder'],
  },
]
