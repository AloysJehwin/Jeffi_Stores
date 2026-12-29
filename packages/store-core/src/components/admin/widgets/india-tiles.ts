// India's states and union territories as squares in about their places (row, column), for a map that needs no outline
// data. Names as stores write them, the old ones too.

export interface Tile {
  code: string
  name: string
  r: number
  c: number
  also?: string[]
}

export const INDIA_TILES: Tile[] = [
  { code: 'JK', name: 'Jammu and Kashmir', r: 0, c: 2 },
  { code: 'LA', name: 'Ladakh', r: 0, c: 3 },
  { code: 'PB', name: 'Punjab', r: 1, c: 1 },
  { code: 'HP', name: 'Himachal Pradesh', r: 1, c: 2 },
  { code: 'UK', name: 'Uttarakhand', r: 1, c: 3, also: ['Uttaranchal'] },
  { code: 'CH', name: 'Chandigarh', r: 2, c: 1 },
  { code: 'HR', name: 'Haryana', r: 2, c: 2 },
  { code: 'DL', name: 'Delhi', r: 2, c: 3, also: ['New Delhi', 'NCT of Delhi'] },
  { code: 'UP', name: 'Uttar Pradesh', r: 2, c: 4 },
  { code: 'BR', name: 'Bihar', r: 2, c: 5 },
  { code: 'SK', name: 'Sikkim', r: 2, c: 6 },
  { code: 'AR', name: 'Arunachal Pradesh', r: 2, c: 7 },
  { code: 'GJ', name: 'Gujarat', r: 3, c: 0 },
  { code: 'RJ', name: 'Rajasthan', r: 3, c: 1 },
  { code: 'MP', name: 'Madhya Pradesh', r: 3, c: 2 },
  { code: 'CG', name: 'Chhattisgarh', r: 3, c: 3, also: ['Chattisgarh'] },
  { code: 'JH', name: 'Jharkhand', r: 3, c: 4 },
  { code: 'WB', name: 'West Bengal', r: 3, c: 5 },
  { code: 'AS', name: 'Assam', r: 3, c: 6 },
  { code: 'NL', name: 'Nagaland', r: 3, c: 7 },
  { code: 'DH', name: 'Dadra and Nagar Haveli and Daman and Diu', r: 4, c: 0, also: ['Daman and Diu', 'Dadra and Nagar Haveli'] },
  { code: 'MH', name: 'Maharashtra', r: 4, c: 1 },
  { code: 'TG', name: 'Telangana', r: 4, c: 2 },
  { code: 'OD', name: 'Odisha', r: 4, c: 3, also: ['Orissa'] },
  { code: 'ML', name: 'Meghalaya', r: 4, c: 5 },
  { code: 'TR', name: 'Tripura', r: 4, c: 6 },
  { code: 'MN', name: 'Manipur', r: 4, c: 7 },
  { code: 'GA', name: 'Goa', r: 5, c: 0 },
  { code: 'KA', name: 'Karnataka', r: 5, c: 1 },
  { code: 'AP', name: 'Andhra Pradesh', r: 5, c: 2 },
  { code: 'MZ', name: 'Mizoram', r: 5, c: 7 },
  { code: 'LD', name: 'Lakshadweep', r: 6, c: 0 },
  { code: 'KL', name: 'Kerala', r: 6, c: 1 },
  { code: 'TN', name: 'Tamil Nadu', r: 6, c: 2 },
  { code: 'PY', name: 'Puducherry', r: 6, c: 3, also: ['Pondicherry'] },
  { code: 'AN', name: 'Andaman and Nicobar Islands', r: 6, c: 6, also: ['Andaman and Nicobar', 'Andaman & Nicobar'] },
]

const norm = (s: string) => s.toLowerCase().replace(/&/g, 'and').replace(/[^a-z]/g, '')

const BY_NAME = new Map<string, Tile>()
for (const t of INDIA_TILES) for (const n of [t.name, t.code, ...(t.also ?? [])]) BY_NAME.set(norm(n), t)

/** The square of a state as a store wrote it ('tamil nadu', 'TN', 'Orissa'). */
export const tileOf = (name: string): Tile | undefined => BY_NAME.get(norm(name))
