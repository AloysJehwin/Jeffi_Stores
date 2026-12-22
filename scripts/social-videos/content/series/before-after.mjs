// Before and after: the manual way, then the same job in the product. Mock-up rows are made up.
export default [
  {
    id: 'ba-notebook-orders',
    batch: 1,
    series: 'before-after',
    title: 'From an order notebook to one order list',
    template: 'before-after',
    theme: 'rose',
    eyebrow: 'Before and after',
    hook: 'Still taking orders in a *notebook*?',
    beats: [
      { text: 'Orders scattered across pages and chats' },
      { text: 'One list for prepaid and COD orders' },
      { text: 'Slip, label and returns from the same order' },
    ],
    data: {
      before: { title: 'Order book', notes: ['Kurta x2 - paid??', 'Call back about size M', 'COD or UPI?', 'Ship Thursday... or Friday', 'Saree return - who?'] },
      after: {
        title: 'Orders',
        rows: [
          { label: '#2087 Indigo kurta', meta: 'UPI, paid', pill: 'Packed', tone: 'ok' },
          { label: '#2086 Silk dupatta', meta: 'Cash on delivery', pill: 'Shipped', tone: 'info' },
          { label: '#2085 Cotton saree', meta: 'UPI, paid', pill: 'Delivered', tone: 'ok' },
          { label: '#2084 Kurta set', meta: 'Return requested', pill: 'Review', tone: 'warn' },
        ],
      },
    },
    caption: 'Move from a notebook to one list for prepaid and COD orders, with the packing slip, the label and any return on the same order.',
    captionHi: 'नोटबुक छोड़ें: प्रीपेड और COD ऑर्डर एक ही लिस्ट में, पैकिंग स्लिप, लेबल और रिटर्न उसी ऑर्डर पर।',
    hashtags: ['#OrderManagement', '#BeforeAndAfter'],
    facts: ['ord.orders'],
  },
]
