import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import glob from 'fast-glob'

// A record id is a UUID; a page that hands a word ("new") to the database answers "Application error" instead of
// "not found". Every page with an id in its address reads it through recordId().
// Payables belongs to the finance work and still reads its id as it did.
const LATER = ['financial/payables/']

describe('admin record pages', () => {
  it('read the id in their address through recordId', () => {
    const pages = glob.sync('admin-service/src/app/\\(admin\\)/admin/**/\\[id\\]/**/page.tsx', { cwd: process.cwd() })
    expect(pages.length).toBeGreaterThan(40)
    const missing = pages.filter(f => !LATER.some(p => f.includes(p)) && !/\brecordId\(/.test(fs.readFileSync(f, 'utf8')))
    expect(missing).toEqual([])
  })
})
