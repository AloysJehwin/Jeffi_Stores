import type { ShowcaseBusiness, ShowcaseContent } from '@/lib/showcase/types'

// Ten made-up sites as saved before the current generator: a ready-made design drawn without full pages, words mostly
// left to the trade's neutral ones, and descriptions the current reading takes for another trade. Their pages were
// drawn with the code of 5e5e831ba into showcase-old-pages.json; showcase-old-sites.test.ts draws them again.

export interface OldSite {
  design: string
  business: ShowcaseBusiness
  content: Partial<ShowcaseContent>
}

const pic = (name: string) => `https://cdn.example.com/test/${name}.webp`
const svc = (...titles: string[]) => titles.map((title, i) => ({ title, description: `${title}, as you need it.`, ...(i === 0 ? { image: pic(title.toLowerCase().replace(/\W+/g, '-')) } : {}) }))
const faq = [{ q: 'Do you take orders ahead?', a: 'Yes, tell us a day ahead.' }]

export const OLD_SITES: OldSite[] = [
  { design: 'bazaar-local', business: { name: 'Steel Point', profession: 'Steel bars and cement dealer', city: 'Madurai', phone: '98765 43210', address: '4 Sample Road', hours: 'Mon to Sat, 9 am to 7 pm' }, content: { services: svc('TMT bars', 'Cement bags', 'Binding wire'), faqs: faq, pictures: [0, 1, 2].map(n => ({ image: pic(`steel-${n}`), alt: 'Steel bars' })) } },
  { design: 'minimalist-practical', business: { name: 'Ink House', profession: 'Tattoo studio', city: 'Chennai', phone: '98765 43211', about: 'We draw every design by hand. Damaged pieces will be replaced free of cost.' }, content: { services: svc('Small tattoos', 'Cover ups'), faqs: faq } },
  { design: 'playful-local', business: { name: 'Fun Box', profession: 'Toy shop', city: 'Coimbatore', phone: '98765 43212', tagline: 'Toys for every age' }, content: { services: svc('Soft toys', 'Board games', 'Puzzles'), pictures: [0, 1, 2].map(n => ({ image: pic(`toys-${n}`), alt: 'Toys' })) } },
  { design: 'soft-personal', business: { name: 'Happy Paws', profession: 'Pet grooming', city: 'Trichy', phone: '98765 43213', about: 'Every pet gets our time and care.' }, content: { services: svc('Bath and dry', 'Nail trim'), reviews: [{ name: 'A visitor', quote: 'Very gentle with our dog.', rating: 5 }] } },
  { design: 'poster-trusted', business: { name: 'Goal Sports', profession: 'Sports shop', city: 'Salem', phone: '98765 43214', hours: 'Every day, 10 am to 9 pm' }, content: { services: svc('Cricket bats', 'Football boots', 'Shuttle rackets'), faqs: faq, reviews: [{ name: 'A visitor', quote: 'Good range of bats.', rating: 5 }, { name: 'Another visitor', quote: 'Fair prices.', rating: 4 }] } },
  { design: 'editorial-personal', business: { name: 'Thread Lines', profession: 'Fashion designing institute', city: 'Madurai', phone: '98765 43215', about: 'Attend a demo class before you join. Our sales team helps you choose a course.' }, content: { services: svc('Diploma course', 'Weekend classes'), faqs: faq } },
  { design: 'brutalist-practical', business: { name: 'Rod Works', profession: 'Bar bending works', city: 'Erode', phone: '98765 43216' }, content: { services: svc('Bar bending', 'Ring making'), words: { headline: 'Bars bent to your drawing' } } },
  { design: 'glass-trusted', business: { name: 'Market Mind', profession: 'Share market training', city: 'Chennai', phone: '98765 43217', tagline: 'Learn to read the market' }, content: { services: svc('Basics course', 'Chart reading'), reviews: [{ name: 'A student', quote: 'Clear and patient teaching.', rating: 5 }, { name: 'Another student', quote: 'Good notes.', rating: 5 }], faqs: faq } },
  { design: 'luxury-portfolio', business: { name: 'Sound Room', profession: 'Recording studio', city: 'Kochi', phone: '98765 43218' }, content: { services: svc('Song recording', 'Dubbing'), work: [0, 1, 2].map(n => ({ title: `Session ${n + 1}`, image: pic(`studio-${n}`) })), pictures: [0, 1].map(n => ({ image: pic(`room-${n}`), alt: 'The studio' })) } },
  { design: 'crafted-local', business: { name: 'Choco Lane', profession: 'Candy store', city: 'Ooty', phone: '98765 43219', address: '9 Sample Bazaar', hours: 'Every day, 10 am to 8 pm', about: 'Home made chocolates since our grandmother started.' }, content: { services: svc('Home made chocolates', 'Fudge'), faqs: faq, pictures: [0, 1, 2].map(n => ({ image: pic(`choco-${n}`), alt: 'Chocolates' })) } },
]
