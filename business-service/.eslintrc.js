// An app imports infra/shared/store-core (@/) and its own code (@business/), never another app.
module.exports = {
  extends: 'next/core-web-vitals',
  settings: { next: { rootDir: __dirname } },
  rules: {
    'no-restricted-imports': ['error', { patterns: [{ group: ['@controller/*', '@storefront/*', '@admin/*', '@business/*', '@showcase/*'].filter(g => g !== '@business/*'), message: 'An app must not import another app; shared code lives in infra/shared/store-core.' }] }],
  },
}
