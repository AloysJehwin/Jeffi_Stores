#!/usr/bin/env node
// Tells Bing and the other IndexNow engines about every page in the ecom sitemap. Run after a release that adds or
// changes public pages: node infra/scripts/indexnow.mjs [--dry-run]
const ORIGIN = 'https://ecom.jeffistores.in'
const text = async path => {
  const res = await fetch(ORIGIN + path)
  if (!res.ok) throw new Error(`${path} answered ${res.status}`)
  return res.text()
}

const [key, sitemap] = await Promise.all([text('/indexnow.txt'), text('/sitemap.xml')])
const urlList = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1].replace(/&amp;/g, '&'))
if (!/^[a-f0-9]{32}$/.test(key.trim()) || !urlList.length) throw new Error('No key or no pages: is the release live?')
console.log(`${urlList.length} pages`)
if (!process.argv.includes('--dry-run')) {
  const res = await fetch('https://api.indexnow.org/indexnow', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ host: new URL(ORIGIN).host, key: key.trim(), keyLocation: `${ORIGIN}/indexnow.txt`, urlList }),
  })
  console.log(`IndexNow answered ${res.status}`)
  if (!res.ok) process.exit(1)
}
