import type { AdminTour } from './types'

export const campaignsTour: AdminTour = {
  id: 'campaigns', match: '/admin/campaigns', version: 1, scope: 'campaigns:read',
  steps: [
    { title: 'campaigns.1.title', body: 'campaigns.1.body' },
    { target: 'campaigns.tabs', title: 'campaigns.2.title', body: 'campaigns.2.body', placement: 'bottom' },
    { target: 'campaigns.overview', title: 'campaigns.3.title', body: 'campaigns.3.body', placement: 'top' },
    { target: 'campaigns.filters', title: 'campaigns.4.title', body: 'campaigns.4.body', placement: 'bottom' },
    { target: 'campaigns.list', title: 'campaigns.5.title', body: 'campaigns.5.body', placement: 'top', mobile: false },
    { target: 'campaigns.new', title: 'campaigns.6.title', body: 'campaigns.6.body', placement: 'bottom' },
  ],
}

export const customerProgramsTour: AdminTour = {
  id: 'customerPrograms', match: '/admin/customer-programs', version: 1, scope: 'campaigns:read',
  steps: [
    { title: 'customerPrograms.1.title', body: 'customerPrograms.1.body' },
    { target: 'programs.tabs', title: 'customerPrograms.2.title', body: 'customerPrograms.2.body', placement: 'bottom' },
    { target: 'programs.overview', title: 'customerPrograms.3.title', body: 'customerPrograms.3.body', placement: 'top' },
    { target: 'programs.section', title: 'customerPrograms.4.title', body: 'customerPrograms.4.body', placement: 'top' },
  ],
}

export const messagingTour: AdminTour = {
  id: 'messaging', match: '/admin/marketing/messaging', version: 1, scope: 'mailer:read',
  steps: [
    { title: 'messaging.1.title', body: 'messaging.1.body' },
    { target: 'messaging.tabs', title: 'messaging.2.title', body: 'messaging.2.body', placement: 'bottom' },
    { target: 'messaging.overview', title: 'messaging.3.title', body: 'messaging.3.body', placement: 'top' },
    { target: 'messaging.filters', title: 'messaging.4.title', body: 'messaging.4.body', placement: 'bottom' },
    { target: 'messaging.table', title: 'messaging.5.title', body: 'messaging.5.body', placement: 'top' },
    { target: 'messaging.new', title: 'messaging.6.title', body: 'messaging.6.body', placement: 'bottom' },
  ],
}

export const messagingTemplatesTour: AdminTour = {
  id: 'messagingTemplates', match: '/admin/marketing/messaging-templates', version: 1, scope: 'templates:read',
  steps: [
    { title: 'messagingTemplates.1.title', body: 'messagingTemplates.1.body' },
    { target: 'templates.tabs', title: 'messagingTemplates.2.title', body: 'messagingTemplates.2.body', placement: 'bottom', indiaOnly: true },
    { target: 'templates.filter', title: 'messagingTemplates.3.title', body: 'messagingTemplates.3.body', placement: 'bottom' },
    { target: 'templates.list', title: 'messagingTemplates.4.title', body: 'messagingTemplates.4.body', placement: 'right', mobile: false },
    { target: 'templates.editor', title: 'messagingTemplates.5.title', body: 'messagingTemplates.5.body', placement: 'left' },
    { target: 'templates.new', title: 'messagingTemplates.6.title', body: 'messagingTemplates.6.body', placement: 'bottom' },
  ],
}

export const couponsTour: AdminTour = {
  id: 'coupons', match: '/admin/coupons', version: 1, scope: 'coupons:read',
  steps: [
    { title: 'coupons.1.title', body: 'coupons.1.body' },
    { target: 'coupons.tabs', title: 'coupons.2.title', body: 'coupons.2.body', placement: 'bottom' },
    { target: 'coupons.overview', title: 'coupons.3.title', body: 'coupons.3.body', placement: 'top' },
    { target: 'coupons.filters', title: 'coupons.4.title', body: 'coupons.4.body', placement: 'bottom' },
    { target: 'coupons.table', title: 'coupons.5.title', body: 'coupons.5.body', placement: 'top' },
    { target: 'coupons.add', title: 'coupons.6.title', body: 'coupons.6.body', placement: 'bottom' },
  ],
}

export const offersTour: AdminTour = {
  id: 'offers', match: '/admin/offers', version: 1, scope: 'coupons:read',
  steps: [
    { title: 'offers.1.title', body: 'offers.1.body' },
    { target: 'offers.tabs', title: 'offers.2.title', body: 'offers.2.body', placement: 'bottom' },
    { target: 'offers.overview', title: 'offers.3.title', body: 'offers.3.body', placement: 'top' },
    { target: 'offers.bank', title: 'offers.4.title', body: 'offers.4.body', placement: 'top' },
    { target: 'offers.intro', title: 'offers.5.title', body: 'offers.5.body', placement: 'bottom' },
    { target: 'offers.add', title: 'offers.6.title', body: 'offers.6.body', placement: 'bottom' },
  ],
}

export const reviewFormsTour: AdminTour = {
  id: 'reviewForms', match: '/admin/review-forms', version: 1, scope: 'review_forms:read',
  steps: [
    { title: 'reviewForms.1.title', body: 'reviewForms.1.body' },
    { target: 'reviewForms.tabs', title: 'reviewForms.2.title', body: 'reviewForms.2.body', placement: 'bottom' },
    { target: 'reviewForms.overview', title: 'reviewForms.3.title', body: 'reviewForms.3.body', placement: 'top' },
    { target: 'reviewForms.filters', title: 'reviewForms.4.title', body: 'reviewForms.4.body', placement: 'bottom' },
    { target: 'reviewForms.table', title: 'reviewForms.5.title', body: 'reviewForms.5.body', placement: 'top' },
    { target: 'reviewForms.add', title: 'reviewForms.6.title', body: 'reviewForms.6.body', placement: 'bottom', mobile: false },
  ],
}

export const socialPostsTour: AdminTour = {
  id: 'socialPosts', match: '/admin/social-posts', version: 1, scope: 'social:read',
  steps: [
    { title: 'socialPosts.1.title', body: 'socialPosts.1.body' },
    { target: 'social.connect', title: 'socialPosts.2.title', body: 'socialPosts.2.body', placement: 'bottom' },
    { target: 'social.tabs', title: 'socialPosts.3.title', body: 'socialPosts.3.body', placement: 'bottom' },
    { target: 'social.calendar', title: 'socialPosts.4.title', body: 'socialPosts.4.body', placement: 'top' },
  ],
}
