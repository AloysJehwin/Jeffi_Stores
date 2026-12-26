export {
  UNITS_SOLD_SQL,
  OPTION_ORDER_SQL,
  SUB_OPTION_ORDER_SQL,
  VARIANT_STOCK_TOTAL_SQL,
  VARIANT_INVENTORY_TOTAL_SQL,
  VARIANT_MIN_PRICE_SQL,
  VARIANT_MIN_PRICE_INCL_GST_SQL,
  VARIANT_MIN_PRICE_EX_GST_SQL,
  VARIANT_MIN_MRP_SQL,
  PRIOR_PRICE_SQL,
  soldAsSql,
  shownPriceSql,
  shownOffSql,
  SHOWN_SAVING_SQL,
  EFFECTIVE_STOCK_SQL,
  PRODUCT_IN_STOCK_SQL,
  EFFECTIVE_PRICE_SQL,
  EFFECTIVE_MRP_SQL,
  PRICE_VARIES_SQL,
  type AnalyticsRange,
  type RevenuePeriod,
} from './shared'
export {
  getAllProducts,
  getProduct,
  getAllCategories,
  getAllBrands,
  getCategoriesWithProducts,
  getBrandsWithProducts,
  getFilteredProducts,
  getFilteredCategories,
  getProductsSummary,
  getFeaturedProductCount,
} from './catalog'
export {
  getBrochureProductsByCategories,
  getBrochureProductsByBrands,
  getBrochureProductsByIds,
  type BrochureProduct,
} from './brochure'
export { getAllOrders, getFilteredOrders, queryOrders, getOrdersSummary, getRecentOrders, getOrder, getReturnRequest } from './orders'
export type { OrdersSummary } from './orders'
export { getCustomers, queryCustomers, getCustomersSummary, getCustomerById } from './customers'
export {
  getDashboardStats,
  getDashboardMetrics,
  getDashboardAnalytics,
  getDashboardPeriod,
  dashboardWindow,
  type DashboardAnalytics,
  type DashboardPeriodCards,
} from './dashboard'
export { getDashboardActivity } from './dashboard-activity'
export { getInsightsSeries, type InsightsSeriesSpec, type InsightsSeriesPart } from './insights-series'
export {
  getRevenueTrendBySource,
  getProductBreakdowns,
  getCustomerStats,
  getCustomerSegments,
  getCustomerChannelMix,
  type RevenueTrend,
  type BreakdownSlice,
  type ProductStats,
  type CustomerStats,
} from './analytics'
