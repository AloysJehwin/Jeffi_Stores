const { baseConfig, withI18n } = require('../infra/shared/store-core/next.base')

module.exports = withI18n(baseConfig({ app: 'business' }))
