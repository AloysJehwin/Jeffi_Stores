import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

// Every channel's console asks the shared routes under marketplaces/[channel]. A folder with a channel's name wins over
// [channel], so a route of its own at the same place would take the shared one away from that channel.
const root = path.resolve(__dirname, '../../src/app/api/(admin)/admin/marketplaces')
const routesIn = (dir: string) =>
  (fs.readdirSync(path.join(root, dir), { recursive: true }) as string[]).filter(f => path.basename(f) === 'route.ts').map(f => path.dirname(f).split(path.sep).join('/'))

describe("a channel's own routes", () => {
  it('stand beside the shared ones, never over them', () => {
    const shared = routesIn('[channel]')
    expect(shared).toContain('console')
    const own = fs.readdirSync(root).filter(dir => dir !== '[channel]')
    expect(own).toContain('ebay')
    expect(own.flatMap(dir => routesIn(dir).filter(r => shared.includes(r)).map(r => `${dir}/${r}`))).toEqual([])
  })
})
