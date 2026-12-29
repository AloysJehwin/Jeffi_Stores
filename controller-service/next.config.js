const { baseConfig, withI18n } = require('../infra/shared/store-core/next.base')
const { HTML_LIMITED_BOT_UA_RE } = require('next/dist/shared/lib/router/utils/html-bots')

// Next streams a page's metadata after its body to everyone but these crawlers, which get it inside <head>. Next's own
// list leaves out Googlebot (it runs scripts) and the AI crawlers, so they met the tools' title, canonical and hreflang last.
const HEAD_FIRST_BOTS = 'Googlebot|GPTBot|OAI-SearchBot|ChatGPT-User|ClaudeBot|Claude-User|Claude-SearchBot|PerplexityBot|Perplexity-User|Amazonbot|CCBot|Bytespider|meta-externalagent|DuckAssistBot'

// KYB's document check (lib/kyb/read.ts) reads PDFs with pdfjs, which loads its worker, fonts and cmaps by path at run time.
const pdfjs = [
  '../node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs',
  '../node_modules/pdfjs-dist/standard_fonts/**/*',
  '../node_modules/pdfjs-dist/cmaps/**/*',
]

module.exports = withI18n({
  ...baseConfig({ app: 'controller' }),
  htmlLimitedBots: new RegExp(`${HTML_LIMITED_BOT_UA_RE.source}|${HEAD_FIRST_BOTS}`, 'i'),
  outputFileTracingIncludes: {
    '/api/ecom/kyb/**': pdfjs,
    '/api/ecom/onboard/**': pdfjs,
    '/api/admin/ecom/**': pdfjs,
  },
})
