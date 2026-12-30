import type { UiStyleId } from '../../studio/ui-styles'
import type { Trade, WordKey } from '@/lib/showcase/words'

// The kinds of business a Showcase is made for, finer than the trade: a sweet shop and a restaurant are both food but
// want other looks, pictures and words. Every way a kind reaches the generator lands here: Google's place type (the
// call's lists), our own list of kinds (places/model.ts PLACES_SUGGESTIONS) and free words ("mithai shop"). Each kind
// names the looks that fit it, best first (a design of another look is offered only when asked for), the stock
// searches and AI subjects of its default pictures (what it sells or the craft, never the shop itself, so a picture
// that is not theirs claims nothing), and neutral words where the trade's would be wrong. An unknown kind gets the
// nearest one: its trade's, else a general one, never an arbitrary look.

export interface TradeKind {
  id: string
  label: string
  trade: Trade
  /** Google place types (Places API) that are this kind. */
  google: string[]
  /** Words that name it; tried in table order, so specific kinds come before broad ones. */
  words: RegExp
  /** The looks that fit, best first. */
  looks: UiStyleId[]
  /** Stock searches for the opening, the story picture and two more, each with fallbacks. */
  photos: [string[], string[], string[], string[]]
  /** What a made picture shows for the opening, the story and a third place: products or craft, no people, no shop. */
  subjects: [string, string, string]
  /** Neutral words of the kind, over its trade's (no fact, number, promise or boast). */
  say?: Partial<Record<WordKey, string>>
}

const k = (id: string, label: string, trade: Trade, google: string[], words: RegExp, looks: UiStyleId[], photos: TradeKind['photos'], subjects: TradeKind['subjects'], say?: TradeKind['say']): TradeKind => ({ id, label, trade, google, words, looks, photos, subjects, say })

export const TRADE_KINDS: TradeKind[] = [
  k('sweets', 'Sweet shop', 'food', ['confectionery', 'candy_store', 'indian_sweet_shop', 'sweet_shop'], /\b(chocolat\w*|sweets?|sweet ?shops?|sweet ?stall|sweet ?mart|mithai\w*|mithaiwala|confectioner\w*|candy|candies|halwa\w*|laddu|ladoo|barfi|burfi|jalebi|rasgulla|mysore ?pak|peda|kaju ?katli|ghee sweets?)\b/i, ['bazaar', 'crafted', 'playful'], [['indian sweets display', 'mithai'], ['indian sweets closeup', 'laddu'], ['festival sweets box', 'indian dessert'], ['sweet shop counter', 'indian sweets']], ['a tray of assorted Indian sweets, close up, warm light', 'ghee sweets and dry fruits on a brass plate, close detail', 'a festive gift box of Indian sweets on a cloth'], {
    eyebrow: 'Sweets and snacks', headline: 'Sweets for every occasion', lead: 'Drop in for something sweet, or tell us what you need for a celebration and we will have it ready.', cta2: 'See our sweets', services_title: 'Our sweets', services_lead: 'A taste of what we make. Ask us what is ready today.', work_title: 'From our counter', why1_title: 'Made with care', why1_text: 'We take our time over every batch and care about how it tastes.', why2_title: 'For every occasion', why2_text: 'Festivals, weddings, birthdays or just because: tell us what you need.', visit_title: 'Come and see us',
  }),
  k('snacks', 'Snacks and namkeen', 'food', ['snack_bar'], /\b(namkeen|snacks?|savou?ries|mixture|murukku|chakli|chips|farsan|bhujia|chaat|pani ?puri|samosas?|bhel)\b/i, ['bazaar', 'playful', 'poster'], [['indian snacks', 'namkeen'], ['indian savory snacks closeup', 'murukku'], ['chaat', 'indian street food'], ['snacks shop', 'indian snacks']], ['a spread of Indian savoury snacks in bowls, close up', 'crisp fried snacks on a steel plate, close detail', 'snacks packed in glass jars on a counter'], {
    eyebrow: 'Snacks and savouries', headline: 'Snacks worth stopping for', lead: 'Crunchy, spicy and made for sharing. Drop in or tell us what you would like.', cta2: 'See our snacks', services_title: 'Our snacks', services_lead: 'A taste of what we make. Ask us what is ready today.', work_title: 'From our counter', visit_title: 'Come and see us',
  }),
  k('bakery', 'Bakery', 'food', ['bakery', 'cake_shop'], /\b(donuts?|doughnuts?|bakery|bakeries|bakers?|bake ?shop|cakes?|cake ?shop|pastr(y|ies)|patisserie|breads?|cookies|cupcakes?|puffs?)\b/i, ['crafted', 'playful', 'soft'], [['bakery display', 'cakes'], ['fresh bread closeup', 'pastries'], ['cake decorating', 'cupcakes'], ['bakery shelves', 'cookies']], ['freshly baked breads and buns on a wooden board, close up', 'a decorated cake on a stand, close detail', 'cookies and pastries on a tray, soft light'], {
    eyebrow: 'Bakery', headline: 'Baked with care', lead: 'Come in for something warm, or order a cake for your celebration.', cta2: 'See what we bake', services_title: 'From our oven', services_lead: 'A taste of what we bake. Ask us about cakes made to order.', work_title: 'From our oven', visit_title: 'Come and see us',
  }),
  k('dessert', 'Ice cream and desserts', 'food', ['ice_cream_shop', 'dessert_shop', 'dessert_restaurant', 'juice_shop'], /\b(ice ?creams?|gelato|desserts?|kulfi|falooda|juices?|milkshakes?|shakes?)\b/i, ['playful', 'soft', 'crafted'], [['ice cream scoops', 'dessert'], ['dessert closeup', 'kulfi'], ['milkshake', 'fruit juice'], ['ice cream parlour', 'desserts']], ['colourful scoops of ice cream in cups, close up', 'a glass of falooda with toppings, close detail', 'fresh fruit juices in glasses on a counter'], {
    eyebrow: 'Desserts', headline: 'Treat yourself', lead: 'Something cool and sweet, any time of day. Drop in or ask us what we have.', cta2: 'See the menu', services_title: 'On the menu', visit_title: 'Come and see us',
  }),
  k('cafe', 'Cafe', 'food', ['cafe', 'coffee_shop', 'tea_house'], /\b(caf[eé]s?|coffee|tea ?(stall|shop|house)?|chai|bistro)\b/i, ['crafted', 'editorial', 'soft'], [['cafe interior', 'coffee'], ['coffee cup closeup', 'latte art'], ['cafe table', 'tea cup'], ['coffee beans', 'cafe']], ['a cup of coffee with snacks on a wooden table, close up', 'tea being poured into a glass, close detail', 'pastries beside a coffee cup, soft light']),
  k('caterer', 'Caterer', 'food', ['catering_service'], /\b(caterers?|catering|banquet food|wedding food|outdoor catering)\b/i, ['crafted', 'luxury', 'editorial'], [['indian buffet', 'catering food'], ['indian food platter', 'thali'], ['banquet table', 'food serving'], ['catering', 'indian food']], ['a buffet of Indian dishes in serving pans, close up', 'a banana leaf meal with many dishes, close detail', 'a laid banquet table with plates and flowers'], {
    eyebrow: 'Catering', headline: 'Food for your celebrations', lead: 'Weddings, functions or a meal for your team: tell us the day and the number of guests.', cta2: 'See our menus', services_title: 'What we cater', services_lead: 'Tell us about your event and we will suggest a menu.', work_title: 'From our kitchen',
  }),
  k('tiffin', 'Tiffin and mess', 'food', ['meal_delivery', 'meal_takeaway'], /\b(tiffin|mess|home ?food|meals?|lunch ?box|dabba|cloud kitchen)\b/i, ['crafted', 'bazaar', 'soft'], [['indian thali', 'home cooked food'], ['indian meal closeup', 'dal rice'], ['lunch box', 'indian food'], ['indian kitchen', 'thali']], ['a home-style Indian thali on a steel plate, close up', 'rice, dal and vegetables in steel bowls, close detail', 'packed lunch boxes with Indian food'], {
    eyebrow: 'Home-style meals', headline: 'Meals like home', lead: 'Simple, homely food. Tell us what you would like and when.', services_title: 'What we cook', work_title: 'From our kitchen',
  }),
  k('restaurant', 'Restaurant', 'food', ['restaurant', 'indian_restaurant', 'vegetarian_restaurant', 'fast_food_restaurant', 'pizza_restaurant', 'chinese_restaurant', 'south_indian_restaurant', 'north_indian_restaurant', 'biryani_restaurant', 'food_court', 'diner', 'bar'], /\b(diners?|(?<!(steel|iron|tmt|gold|chocolate|candy) )bars?(?! bending)|pubs?|grill\w*|sandwich\w*|steak\w*|(pure )?veg(etarian)? hotels?|non[- ]?veg hotels?|meals hotels?|restaurants?|biryani|pizza\w*|dhaba|eatery|eateries|canteen|dosa|idli|parotta|shawarma|burgers?|fast ?food|food ?(court|stall|joint)s?|bhavan)\b/i, ['crafted', 'editorial', 'bazaar'], [['restaurant food', 'indian food'], ['plated indian food', 'biryani'], ['restaurant table', 'indian curry'], ['restaurant interior', 'food']], ['a table of plated Indian dishes, close up, warm light', 'a bowl of biryani with spices, close detail', 'freshly made dosas and chutneys on a plate']),
  k('grocery', 'Grocery store', 'shop', ['grocery_store', 'food_store', 'supermarket', 'convenience_store', 'market', 'butcher_shop', 'liquor_store'], /^(?!.*\b(aquariums?|pets?)\b).*\b(food stores?|(?<!share |stock )markets?|convenience|butcher\w*|meat|chicken|mutton|fish|liquor|wine ?shops?|grocer(y|ies)|kirana|provisions?|supermarkets?|general stores?|departmental|fruits?|vegetables?|dairy|milk|organic)\b/i, ['bazaar', 'crafted', 'playful'], [['grocery store shelves', 'groceries'], ['fresh vegetables', 'spices'], ['fruit market', 'rice grains'], ['grocery shop', 'provisions']], ['sacks of rice, lentils and spices, close up', 'fresh vegetables in baskets, close detail', 'neatly stacked grocery shelves with jars']),
  k('jeweller', 'Jeweller', 'shop', ['jewelry_store'], /\b(jewell?er(y|s)?|jewel\w*|ornaments?|diamonds?|gold ?smiths?|gold ?covering|gold and silver|silver (articles|jewell\w*))\b/i, ['luxury', 'editorial', 'crafted'], [['jewellery display', 'gold jewellery'], ['gold necklace closeup', 'jewellery'], ['silver jewellery', 'earrings'], ['jewellery shop', 'gold bangles']], ['gold jewellery on a velvet stand, close up', 'a gold necklace detail, close up', 'silver earrings and bangles on silk'], {
    eyebrow: 'Jewellery', headline: 'Jewellery for every occasion', lead: 'Come in and take your time, or tell us what you are looking for.', cta2: 'See our jewellery', services_title: 'What we make and sell', work_title: 'From our showcase',
  }),
  k('tailor', 'Tailor', 'repair', ['tailor'], /\b(tailor(s|ing)?\b(?! (classes|courses?|institutes?|training))|stitching|alterations?|blouse|darzi|embroidery)\b/i, ['crafted', 'editorial', 'minimalist'], [['tailor sewing', 'sewing machine'], ['fabric closeup', 'measuring tape'], ['sewing thread', 'tailoring'], ['tailor shop', 'fabric rolls']], ['a sewing machine with fabric and thread, close up', 'a measuring tape and scissors on cloth, close detail', 'rolls of colourful fabric on shelves'], {
    eyebrow: 'Tailoring', headline: 'Stitched to fit you', lead: 'Bring your fabric or your idea, and we will talk it through with you.', cta2: 'See what we stitch', services_title: 'What we stitch', work_title: 'Recent work',
  }),
  k('boutique', 'Boutique and clothing', 'shop', ['clothing_store', 'womens_clothing_store', 'mens_clothing_store', 'childrens_clothing_store', 'shoe_store', 'boutique'], /\b(boutiques?|clothing|clothes|garments?|fashion(?! design)|apparel|kurtas?|readymades?|footwear|shoes?|sarees?|silks?|textiles?|handlooms?)\b/i, ['editorial', 'luxury', 'bazaar'], [['clothing boutique', 'fashion store'], ['fabric closeup', 'saree'], ['clothes rack', 'textiles'], ['boutique interior', 'garments']], ['folded fabrics in rich colours, close up', 'a silk saree draped on a stand, close detail', 'clothes on a rack in soft light']),
  k('barber', 'Barber', 'beauty', ['barber_shop'], /\b(barbers?|barber ?shop|men'?s salon|(?<!pet )grooming|shave)\b/i, ['minimalist', 'poster', 'brutalist'], [['barber shop', 'barber tools'], ['barber chair', 'straight razor'], ['hair clippers', 'grooming'], ['barbershop interior', 'barber']], ['barber tools laid out on a counter, close up', 'a straight razor and brush, close detail', 'a classic barber chair in soft light']),
  k('salon', 'Salon', 'beauty', ['beauty_salon', 'hair_salon', 'hair_care', 'nail_salon', 'makeup_artist'], /\b(salons?|saloo?ns?|parlou?rs?|beauty|beauticians?|makeup|make-up|bridal|mehe?ndi|nails?|hair\w*|threading|waxing|unisex)\b/i, ['soft', 'luxury', 'glass'], [['salon interior', 'beauty salon'], ['hair styling tools', 'makeup brushes'], ['spa treatment', 'nail art'], ['beauty products', 'salon chair']], ['makeup brushes and beauty products on a vanity, close up', 'hair styling tools laid out neatly, close detail', 'towels, oils and flowers set for a treatment'], {
    eyebrow: 'Beauty and care', services_title: 'Our services',
  }),
  k('spa', 'Spa and wellness', 'beauty', ['spa', 'massage', 'wellness_center', 'sauna'], /\b(sauna|spa|massage|wellness|ayurvedic massage|aromatherapy)\b/i, ['luxury', 'soft', 'minimalist'], [['spa', 'massage stones'], ['spa candles', 'essential oils'], ['spa towels', 'wellness'], ['spa room', 'relaxation']], ['spa stones, candles and oils, close up', 'folded towels with flowers, close detail', 'a calm treatment room in soft light']),
  k('optician', 'Optician', 'health', ['optician'], /\b(optic\w*|opticians?|spectacles?|eye ?wear|glasses|lenses)\b/i, ['minimalist', 'glass', 'soft'], [['eyeglasses display', 'spectacles'], ['eyeglasses closeup', 'glasses'], ['optical shop', 'sunglasses'], ['eye test', 'eyewear']], ['eyeglass frames on a shelf, close up', 'a pair of glasses on a table, close detail', 'sunglasses arranged on a display']),
  k('dental', 'Dental clinic', 'health', ['dentist', 'dental_clinic'], /\b(dent\w*|orthodont\w*|teeth|tooth)\b/i, ['soft', 'minimalist', 'glass'], [['dental clinic', 'dentist chair'], ['dental tools', 'toothbrush'], ['dental care', 'clinic interior'], ['dental office', 'teeth care']], ['a clean dental chair in a bright room', 'dental tools laid out neatly, close detail', 'toothbrushes and care items on a shelf']),
  k('pharmacy', 'Pharmacy', 'health', ['pharmacy', 'drugstore'], /\b(pharmac\w*|chemists?|medicals|medical (stores?|shops?|halls?)|drug ?store)\b/i, ['minimalist', 'soft', 'glass'], [['pharmacy shelves', 'medicine'], ['medicine closeup', 'pharmacy'], ['pharmacy counter', 'healthcare'], ['pharmacy store', 'medicines']], ['neat pharmacy shelves with boxes, close up', 'medicine packs on a counter, close detail', 'a first aid kit and care items']),
  k('clinic', 'Clinic', 'health', ['doctor', 'hospital', 'medical_clinic', 'physiotherapist', 'medical_lab', 'chiropractor', 'skin_care_clinic'], /\b(chiropract\w*|clinics?|doctors?|dr\.?|hospitals?|physio\w*|diagnostic\w*|labs?|scan\w*|medical|health\w*|homeo\w*|ayurved\w*|siddha|dermat\w*|paediatric\w*|pediatric\w*|gyn\w*|ortho\w*|ent|nursing)\b/i, ['minimalist', 'soft', 'glass'], [['medical clinic reception', 'clinic'], ['stethoscope desk', 'doctor tools'], ['clinic interior', 'healthcare'], ['medical care', 'hospital room']], ['a stethoscope on a clean desk, close up', 'a calm, bright clinic room', 'medical care items on a tray, close detail']),
  k('vet', 'Vet and pets', 'health', ['veterinary_care', 'pet_store', 'pet_care'], /\b(vets?|veterinar\w*|pets?|pet ?shop|dogs?|cats?|aquarium|grooming for pets)\b/i, ['playful', 'soft', 'crafted'], [['pet shop', 'pet supplies'], ['dog portrait', 'cat'], ['veterinary clinic', 'pet food'], ['aquarium fish', 'pets']], ['pet bowls, toys and treats, close up', 'a happy dog resting, close detail', 'pet supplies neatly on shelves']),
  k('gym', 'Gym and fitness', 'health', ['gym', 'fitness_center', 'sports_club', 'sports_complex'], /\b(gyms?|fitness|workout|crossfit|zumba|aerobics|martial arts|karate|boxing|sports (clubs?|academy|academies|complex|coaching))\b/i, ['poster', 'brutalist', 'glass'], [['gym equipment', 'dumbbells'], ['kettlebells', 'weights'], ['gym interior', 'fitness'], ['treadmill', 'workout']], ['dumbbells on a rack, close up', 'a kettlebell and rope on the floor, close detail', 'an empty gym with equipment in morning light']),
  k('yoga', 'Yoga', 'health', ['yoga_studio'], /\b(yoga|meditation|pilates|pranayama)\b/i, ['soft', 'minimalist', 'crafted'], [['yoga studio', 'yoga mat'], ['yoga mat closeup', 'meditation'], ['calm room', 'yoga'], ['yoga props', 'wellness']], ['rolled yoga mats in a bright room, close up', 'a calm corner with a mat and plants, close detail', 'meditation cushions in soft light']),
  k('playschool', 'Play school', 'teaching', ['preschool', 'kindergarten', 'child_care_agency'], /\b(child ?care|play ?schools?|pre-?schools?|kindergarten|day ?care|creche|montessori|kids? ?zone)\b/i, ['playful', 'soft', 'crafted'], [['colorful classroom', 'kids toys'], ['crayons', 'building blocks'], ['kids books', 'classroom'], ['playground', 'toys']], ['colourful building blocks on a table, close up', 'crayons and drawings, close detail', 'a bright classroom with small chairs']),
  k('driving', 'Driving school', 'teaching', ['driving_school'], /\b(driving ?schools?|driving classes|learn driving)\b/i, ['poster', 'minimalist', 'soft'], [['car steering wheel', 'driving'], ['car dashboard', 'road'], ['open road', 'car keys'], ['driving lesson', 'car']], ['a car steering wheel and dashboard, close up', 'car keys on a table, close detail', 'an open road in morning light']),
  k('arts', 'Dance, music and art classes', 'teaching', ['dance_school', 'music_school', 'art_school', 'art_studio'], /\b(art (schools?|studios?|classes)|dance|music|singing|guitar|keyboard|veena|violin|drawing|painting classes|art classes|bharatanatyam|carnatic)\b/i, ['playful', 'poster', 'soft'], [['dance studio', 'music instruments'], ['musical instruments closeup', 'paint brushes'], ['dance shoes', 'art supplies'], ['music class', 'studio']], ['musical instruments on a stand, close up', 'ankle bells and a drum, close detail', 'paint brushes and colours on a table']),
  k('tuition', 'Tuition and coaching', 'teaching', ['tutoring_service', 'school', 'educational_institution', 'library', 'primary_school', 'secondary_school'], /\b(education\w*|librar(y|ies)|universit(y|ies)|colleges?|tuitions?|tutors?|tutoring|coaching|classes|class|academy|academies|institutes?|schools?|lessons?|courses?|training|neet|jee|exam)\b/i, ['soft', 'editorial', 'minimalist'], [['classroom desks', 'books'], ['books and notebooks', 'study'], ['library shelves', 'classroom'], ['study desk', 'notebooks']], ['books and notebooks on a desk, close up', 'a pencil on a notebook page, close detail', 'a bright empty classroom'], {
    eyebrow: 'Tuition and coaching', headline: 'Learning that makes sense', lead: 'Tell us the class and the subject, and we will explain how we can help.', cta2: 'See our classes', services_title: 'What we teach', services_lead: 'Ask us about subjects, classes and timings.', work_title: 'Take a look around',
  }),
  k('garage', 'Garage and car repair', 'repair', ['car_repair', 'car_wash', 'auto_parts_store', 'tire_shop', 'car_dealer', 'motorcycle_repair', 'motorcycle_dealer'], /\b((car|bike|auto(mobile)?|motor ?cycle) (dealers?|showrooms?)|garages?|mechanics?|car (repair|service|wash|care)|auto ?(repair|works|garage|parts|mobiles?)|tyres?|tires?|bikes?|two[- ]?wheelers?|scooters?|motor\w*|vehicles?|denting|painting booth)\b/i, ['poster', 'minimalist', 'brutalist'], [['car workshop', 'auto repair'], ['mechanic tools', 'wrench set'], ['car engine', 'tyres'], ['car service', 'garage tools']], ['mechanic tools on a workbench, close up', 'a car engine bay, close detail', 'a row of tyres in a workshop'], {
    eyebrow: 'Car and bike care', headline: 'Repairs done right', lead: 'Tell us what your vehicle needs, and we will look at it and explain the work.', cta2: 'See our services', services_title: 'What we fix', work_title: 'In the workshop',
  }),
  k('mobile', 'Mobile and electronics', 'repair', ['cell_phone_store', 'electronics_store', 'computer_store', 'mobile_phone_repair_shop', 'electronics_repair_shop'], /\b(mobiles?|(smart|cell|i-?)?phones?|laptops?|computers?|electronics|gadgets?|cctv|tablets?|refurbished|screen replacement)\b/i, ['glass', 'minimalist', 'poster'], [['smartphones display', 'electronics store'], ['phone repair tools', 'circuit board'], ['laptop desk', 'gadgets'], ['electronics shop', 'phone accessories']], ['smartphones and accessories on a counter, close up', 'phone repair tools and a circuit board, close detail', 'a laptop and gadgets on a clean desk']),
  k('appliance', 'Appliance and AC service', 'repair', ['appliance_store', 'appliance_repair_service', 'hvac_contractor'], /\b(hvac|appliances?|ac (service|repair)|air ?conditioners?|fridge|refrigerators?|washing machines?|ro (service|purifier)|water purifiers?|inverter|ups)\b/i, ['minimalist', 'poster', 'glass'], [['air conditioner service', 'appliance repair'], ['repair tools', 'technician tools'], ['washing machine', 'air conditioner'], ['appliance store', 'home appliances']], ['technician tools beside an AC unit, close up', 'a toolbox with meters and wires, close detail', 'clean home appliances in a row']),
  k('homeservice', 'Home services', 'repair', ['electrician', 'plumber', 'painter', 'locksmith', 'roofing_contractor', 'general_contractor', 'moving_company', 'house_cleaning_service', 'pest_control_service', 'laundry'], /\b(movers|moving|packers|electricians?|electrical works?|plumb\w*|painters?|painting works?|carpent\w*|cleaning|cleaners?|pest|locksmiths?|welding|fabrication|contractors?|construction|movers|packers|laundry|dry ?clean\w*|ironing|interior works?|bar bending)\b/i, ['poster', 'minimalist', 'brutalist'], [['home repair tools', 'toolbox'], ['plumbing pipes', 'electrical wires'], ['paint roller', 'tools'], ['work tools', 'repair']], ['a toolbox with tools on a floor, close up', 'pipes, wires and fittings, close detail', 'a paint roller and tray beside a fresh wall']),
  k('hardware', 'Hardware store', 'shop', ['hardware_store', 'home_improvement_store', 'building_materials_store', 'paint_store'], /\b(home improvement|hardwares?|paints?|tiles?|sanitary(ware)?|cement|steel|building materials|pipes? and fittings|electricals?|plywood|bolts?|tools)\b/i, ['bazaar', 'poster', 'minimalist'], [['hardware store', 'tools'], ['power tools', 'nuts and bolts'], ['paint cans', 'pipes fittings'], ['hardware shelves', 'building materials']], ['neat shelves of tools and fittings, close up', 'nuts, bolts and screws in trays, close detail', 'paint cans and brushes in a row'], {
    eyebrow: 'Hardware and supplies', headline: 'What you need to get it done', lead: 'Tell us what you are working on and we will help you find the right things.', cta2: 'See what we stock', services_title: 'What we stock', services_lead: 'Ask us if you do not see what you need.', work_title: 'In the shop',
  }),
  k('furniture', 'Furniture and interiors', 'shop', ['furniture_store', 'home_goods_store', 'interior_designer'], /\b(home goods|furniture|interiors?|interior design\w*|sofas?|beds?(?! and breakfast)|mattress\w*|curtains?|decor|modular kitchen|wood ?works?)\b/i, ['editorial', 'crafted', 'minimalist'], [['furniture showroom', 'wooden furniture'], ['wooden chair', 'interior'], ['living room interior', 'sofa'], ['furniture workshop', 'decor']], ['a wooden chair and table in soft light, close up', 'wood grain and joinery, close detail', 'a calm living room with a sofa and plants']),
  k('florist', 'Florist and nursery', 'shop', ['florist', 'garden_center', 'plant_nursery'], /\b(florists?|flowers?|bouquets?|nurser(y|ies)|plants?|garden\w*|garland)\b/i, ['soft', 'crafted', 'playful'], [['flower shop', 'bouquet'], ['flowers closeup', 'roses'], ['plant nursery', 'potted plants'], ['garland flowers', 'florist']], ['a bouquet of fresh flowers, close up', 'jasmine garlands, close detail', 'potted plants in rows in a nursery']),
  k('photo', 'Photography', 'events', ['photographer', 'photography_studio'], /\b(photograph\w*|photo ?studios?|videograph\w*|cinematograph\w*)\b/i, ['editorial', 'luxury', 'minimalist'], [['camera equipment', 'photography'], ['camera lens closeup', 'studio lights'], ['photo studio', 'camera'], ['wedding decor', 'event photography']], ['a camera and lenses on a table, close up', 'a camera lens, close detail', 'studio lights set up in an empty studio']),
  k('events', 'Events and decoration', 'events', ['event_planner', 'wedding_venue', 'banquet_hall', 'event_venue', 'party_store'], /\b(events?|weddings?|decorat\w*|planners?|dj|tent|mandap|party|parties|banquets?|marriage halls?|kalyana mandapam|function halls?)\b/i, ['luxury', 'editorial', 'playful'], [['wedding decor', 'event stage'], ['flower decoration', 'table setting'], ['banquet hall', 'decor lights'], ['party decoration', 'event']], ['a decorated stage with flowers and lights', 'a table set for a celebration, close detail', 'flower decorations and lights at an event']),
  k('printing', 'Printing and stationery', 'office', ['print_shop', 'stationery_store'], /\b(print\w*|press|xerox|photocopy|flex|banners?|stationery|visiting cards?)\b/i, ['playful', 'editorial', 'poster'], [['printing press', 'stationery'], ['stationery desk', 'paper'], ['printed cards', 'business cards'], ['print shop', 'paper']], ['stacks of printed cards and paper, close up', 'pens, notebooks and stationery, close detail', 'a printing machine with fresh prints, close detail']),
  k('gifts', 'Gifts, books and toys', 'shop', ['book_store', 'gift_shop', 'toy_store'], /\b(books?|gifts?|toys?|novelt(y|ies)|fancy (stores?|shops?))\b/i, ['playful', 'crafted', 'bazaar'], [['gift shop', 'toys'], ['book shop', 'books'], ['wrapped gifts', 'toy shelf'], ['toy shop', 'toys']], ['wrapped gifts on a shelf, close up', 'books stacked on a shop shelf, close detail', 'colourful toys on a shelf']),
  k('stay', 'Hotel and homestay', 'stay', ['lodging', 'hotel', 'guest_house', 'resort_hotel', 'hostel', 'bed_and_breakfast', 'motel', 'campground', 'cottage'], /\b(motels?|camp ?(sites?|grounds?)|campgrounds?|bed and breakfast|hotels?|homestays?|home ?stays?|guest ?houses?|resorts?|lodges?|lodging|hostels?|villas?|cottages?|b ?& ?b|bnb|inns?|paying guests?|pg|rooms)\b/i, ['luxury', 'crafted', 'soft'], [['hotel room', 'homestay'], ['bed linen', 'room interior'], ['balcony view', 'breakfast table'], ['resort', 'guest room']], ['a neatly made bed with pillows in soft light', 'a breakfast tray with tea, close detail', 'a calm balcony with chairs and plants']),
  k('travel', 'Travel', 'office', ['travel_agency', 'taxi_service', 'car_rental', 'tour_agency'], /\b(travels?|tours?|tourism|taxi|cabs?|car rental|holidays?|trek\w*|tickets?|visa)\b/i, ['glass', 'editorial', 'playful'], [['travel destination', 'road trip'], ['beach holiday', 'mountains'], ['airplane window', 'travel'], ['car travel', 'suitcase']], ['a suitcase and a map, close up', 'mountains at sunrise from a road', 'a calm beach in morning light']),
  k('realestate', 'Real estate', 'office', ['real_estate_agency', 'real_estate_agent', 'apartment_complex'], /\b(real estate|propert(y|ies)|realtors?|builders?|apartments?|plots?|flats?|villas for sale)\b/i, ['luxury', 'minimalist', 'glass'], [['apartment building', 'modern house'], ['house keys', 'interior'], ['city skyline', 'home'], ['villa', 'apartment']], ['a modern apartment building in daylight', 'house keys on a table, close detail', 'a bright empty living room']),
  k('professional', 'Professional services', 'office', ['lawyer', 'accounting', 'insurance_agency', 'consultant', 'finance', 'bank', 'corporate_office', 'courier_service', 'employment_agency'], /\b(banks?|corporate|offices?|pawn\w*|money ?lend\w*|lawyers?|advocates?|legal|law|accountants?|accounting|auditors?|chartered|ca firm|tax\w*|gst|insurance|consult\w*|finance|loans?|courier|agency|agencies|marketing|software|it services|architects?)\b/i, ['minimalist', 'editorial', 'luxury'], [['office desk', 'documents'], ['law books', 'pen and paper'], ['meeting room', 'office'], ['modern office', 'workspace']], ['a tidy desk with documents and a pen, close up', 'books on a shelf, close detail', 'a calm meeting room in daylight']),
]

/** For a kind nobody could name: per trade the nearest kind, and a general one. */
const NEAREST: Record<Trade, string> = { food: 'restaurant', beauty: 'salon', health: 'clinic', repair: 'homeservice', shop: 'general-shop', teaching: 'tuition', events: 'events', office: 'professional', stay: 'stay', other: 'general' }

export const GENERAL_KINDS: TradeKind[] = [
  k('general-shop', 'Shop', 'shop', ['department_store', 'discount_store', 'wholesaler', 'sporting_goods_store', 'shopping_mall', 'variety_store'], /\b(stores?|shops?|traders?|trading|marts?|emporium|wholesal\w*|department|discount|agencies|dealers?|showrooms?|goods)\b/i, ['bazaar', 'minimalist', 'soft'], [['local shop', 'shop shelves'], ['shop counter', 'products'], ['store display', 'shop'], ['retail shop', 'store']], ['neatly arranged products on shelves, close up', 'a shop counter with goods, close detail', 'products in baskets in soft light']),
  k('general', 'Local business', 'other', [], /$^/, ['soft', 'minimalist', 'crafted'], [['small business', 'workspace'], ['desk with tools', 'work'], ['bright room', 'office'], ['local business', 'shop']], ['a tidy workspace in soft light, close up', 'tools of the trade on a table, close detail', 'a bright, welcoming room']),
]

const ALL = [...TRADE_KINDS, ...GENERAL_KINDS]
const BY_ID = new Map(ALL.map(x => [x.id, x]))
const BY_GOOGLE = new Map(ALL.flatMap(x => x.google.map(g => [g, x] as const)))

export const tradeKind = (id: unknown): TradeKind | null => (typeof id === 'string' ? (BY_ID.get(id) ?? null) : null)

/** The kind's nearest when nothing names one: the trade's, else the general one. */
export const nearestKind = (trade?: Trade | null): TradeKind => BY_ID.get(NEAREST[trade ?? 'other']) ?? GENERAL_KINDS[1]

/** The kind some words name, or null: the first kind in table order whose words they contain. */
export function kindInWords(text: string | null | undefined): TradeKind | null {
  const s = (text ?? '').replace(/[_-]+/g, ' ')
  if (!s.trim()) return null
  return TRADE_KINDS.find(x => x.words.test(s)) ?? null
}

export interface KindInput {
  /** Google place types, the primary one first. */
  google?: (string | null | undefined)[]
  /** The category or profession (Google's type name, our list's kind, what the owner typed). */
  category?: string | null
  /** What they said they do. */
  words?: string | null
  /** Their services' titles. */
  services?: (string | null | undefined)[]
  /** The business's name ("Anand Sweets"): read last. */
  name?: string | null
}

/**
 * The kind of a business, in the order the inputs are sure: a Google type, the category, what they said, their
 * services, their name. `fallback` is the trade an older reading gave, for the nearest kind when none names one.
 */
export function kindOfBusiness(o: KindInput, fallback?: Trade | null): TradeKind {
  for (const g of o.google ?? []) {
    const hit = g ? BY_GOOGLE.get(g.trim().toLowerCase()) : undefined
    if (hit) return hit
  }
  for (const text of [o.category, o.words, (o.services ?? []).filter(Boolean).join(', '), o.name]) {
    const hit = kindInWords(text)
    if (hit) return hit
  }
  // A shop of no kind we know is a shop all the same.
  if (!fallback || fallback === 'shop' || fallback === 'other') if ([o.category, o.words].some(t => GENERAL_KINDS[0].words.test(t ?? ''))) return GENERAL_KINDS[0]
  return nearestKind(fallback)
}

/** How well a look fits a kind: 3 for its first, 2, 1, else 0. */
export const lookFit = (kind: TradeKind, look: UiStyleId): number => {
  const i = kind.looks.indexOf(look)
  return i < 0 ? 0 : kind.looks.length - i
}
