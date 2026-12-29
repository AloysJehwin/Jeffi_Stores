# Integration keys still to obtain

These apps have to be created and approved before their features can connect. Each section lists:
- where to create the app
- what to register
- which env keys to set
- how long approval usually takes

Approval times are typical, not promised. Start the slow ones first: Amazon Ads, LinkedIn and Google verification.

These are platform keys: they live only in the secret stores (AWS Secrets Manager and Azure Key Vault) and are never typed into a portal. Only a store's own app is saved from its admin.

To track these approvals, use **Setup guide → Platform apps** in the flagship admin (`/admin/setup`). Only the administrator sees that tab. Each app shows whether its env keys are set in this admin-service. You can record when you applied, mark it approved, or skip it. A store's own setup steps, including the "Use your own credentials" guides, are on the **Your store** tab.

## Redirect URIs

Every sign-in returns to one fixed platform host. The signed `state` carries the store, so one registration covers every tenant.

| Environment | Base |
|---|---|
| Production | `https://admin.jeffistores.in` |
| Local | `http://localhost:3000` (`ADMIN_BASE_URL`) |

Register both where the provider allows it. The Accounts tab on Social Posts also shows the exact URI for each network.

| Feature | Callback path |
|---|---|
| Amazon Seller (SP-API) | `/api/admin/integrations/amazon/callback` |
| Amazon Ads | `/api/admin/integrations/amazon-ads/callback` |
| Social Posts: Facebook and Instagram (Meta app) | `/api/admin/social/callback` |
| Meta Ads (Meta app) | `/api/admin/integrations/meta-ads/callback` |
| Pinterest, LinkedIn, X, Google Business Profile, YouTube | `/api/admin/social/network/callback` |
| Flipkart seller sign-in | `/api/admin/flipkart/oauth/callback` |

Production example: `https://admin.jeffistores.in/api/admin/social/network/callback`.

These callbacks run in **admin-service** (every `/api/admin/*` path is routed there), so the keys must reach the store apps' secret `jeffi/store`, not only the controller.

## Where to put the keys

| Environment | Where |
|---|---|
| Local | `.env.local.overrides` at the repo root, then restart `npm run dev`. Not `.env.local`, which `predev` rewrites from Secrets Manager. |
| Production | `jeffi/production` in Secrets Manager. The store apps (storefront, admin, business) read `jeffi/store`, which `infra/deploy/k8s/bootstrap/store-secret.sh` copies from `jeffi/production` on every release (`infra/deploy/k8s/README.md`). Do not paste keys in chat or commit them. |

## Platform credentials

Keys for the services the platform provides to every store live only in the secret stores (AWS Secrets Manager and Azure Key Vault) and reach pods as env vars. No controller or admin screen asks for them; the controller's Providers page holds their non-secret settings and tests them. A store's own accounts (marketplaces, social, ads, own OAuth apps, own delivery account) are entered by its owner in the store admin.

| Service | Env names | Secrets (Key Vault names use dashes) |
|---|---|---|
| Central Razorpay | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | `jeffi/production`, `jeffi/store` |
| Central Delhivery | `DELHIVERY_API_KEY` | `jeffi/production`, `jeffi/store` |
| Twilio | `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` (optionally `TWILIO_API_KEY_SID`, `TWILIO_API_KEY_SECRET`) | `jeffi/production`, `jeffi/store`, `jeffi/messaging/production` |
| AWS SMS and WhatsApp | `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | `jeffi/production`, `jeffi/store`, `jeffi/messaging/production` |
| Calls and speech | `EXOTEL_API_KEY`, `EXOTEL_API_TOKEN`, `SARVAM_API_KEY`, `AZURE_SPEECH_KEY` | `jeffi/production` (`voice-secret.sh` copies them to voice-service) |
| AI providers | see `infra/deploy/k8s/bootstrap/ai-gateway-secret.sh` | `jeffi/ai-gateway/production`, `jeffi/production` |
| Stock photos | `PEXELS_API_KEY`, `PIXABAY_API_KEY` | `jeffi/ai-gateway/production` or `jeffi/production`; then run `ai-gateway-secret.sh` by hand (`JEFFI_CLOUD=azure` reads the Key Vault copies) and restart the gateway (no release does it) |
| Google Places (Outreach › Lists › Find businesses) | `GOOGLE_PLACES_API_KEY`: a Google Cloud key restricted to the Places API (New) | `jeffi/production` only (controller; `store-secret-exclude.txt` keeps it out of `jeffi/store`). `infra/scripts/set-secret.sh GOOGLE_PLACES_API_KEY`, then `bash infra/deploy/azure/kv-sync.sh` and `--apply`; Providers › Registry › Google Places › Test checks it for free |
| Workflow secrets (`{{secrets.NAME}}`) | `WORKFLOW_SECRET_<NAME>` | `jeffi/production` only |

`infra/deploy/k8s/bootstrap/ensure-release-secrets.sh` warns when `META_APP_ID` or `META_APP_SECRET` is missing from `jeffi/production`.

---

## 1. Amazon Ads API (Sponsored Products console)

Keys: `AMAZON_ADS_CLIENT_ID` and `AMAZON_ADS_CLIENT_SECRET`.

1. **Create a security profile.** Go to developer.amazon.com, then Login with Amazon, then Create a New Security Profile. Use the Jeffi Stores name, privacy URL and logo.
2. **Set Web Settings on that profile:**
   - Allowed Origins: `https://admin.jeffistores.in`
   - Allowed Return URLs: `https://admin.jeffistores.in/api/admin/integrations/amazon-ads/callback` and the localhost version
3. **Apply for Amazon Ads API access** at advertising.amazon.com/API, under "Apply for access". Name the security profile above, and describe the use as "managing our own Sponsored Products campaigns on amazon.in and those of stores on our platform".
4. **After approval:**
   - Copy the profile's Client ID and Client Secret into the two keys.
   - The scope requested is `advertising::campaign_management`.
   - India uses the EU endpoint, which is the default, so nothing else needs setting.

Approval usually takes 1 to 3 weeks. The advertiser account must be active and have spent before.

## 2. Amazon SP-API app ("Connect with Amazon" for stores)

Keys: `AMAZON_SP_APP_ID`, `AMAZON_LWA_APP_CLIENT_ID` and `AMAZON_LWA_APP_CLIENT_SECRET`.

The flagship already works through `AMAZON_LWA_CLIENT_ID` and the refresh token. These keys are only for other stores connecting their own seller accounts.

1. **Register as a developer.** In Seller Central (sellercentral.amazon.in), go to Apps and Services, then Develop Apps (Developer Central).
2. **Complete the developer profile.**
   - Pick "public developer" so other sellers can authorise the app.
   - Roles: Product Listing (listings and product type definitions), Pricing, Inventory and Order Tracking (orders, order notifications, returns reports), Amazon Fulfilment (FBA stock and returns), Selling Partner Insights (the connection test), Finance and Accounting (settlement reports and the Finances API) and Brand Analytics (the sales and traffic report, `GET_SALES_AND_TRAFFIC_REPORT`).
   - A role added later reaches a seller only after they authorise the app again.
   - Also request the restricted Direct-to-Consumer Shipping role for Easy Ship and shipment confirmation. It needs the security questionnaire. Imported orders carry only city, state and PIN code, never the buyer's name or street.
3. **Add a new app client** with the API type SP-API.
4. **Set the OAuth fields:**
   - OAuth Redirect URI: `https://admin.jeffistores.in/api/admin/integrations/amazon/callback`
   - Login URI: `https://admin.jeffistores.in/api/admin/integrations/amazon/login` (Amazon calls it during sign-in; a bare host does not work)
5. **Copy the IDs:**
   - The App ID (`amzn1.sp.solution...`) goes into `AMAZON_SP_APP_ID`.
   - The LWA credentials (View under the app) go into `AMAZON_LWA_APP_CLIENT_ID` and `AMAZON_LWA_APP_CLIENT_SECRET`.
6. **Until the app is published,** set `AMAZON_SP_APP_DRAFT=true` so consent uses the draft (beta) flow.

A store using its own SP-API app registers the same two URIs; its app panel in the admin shows them.

A saved connection talks to production unless a host is chosen or `AMAZON_SP_API_HOST` is set. Optional overrides: `AMAZON_ORDERS_API=v0` (old Orders calls), `AMAZON_CARRIER_CODES_JSON` (courier name to Amazon carrier code for self-ship confirmation; it overrides the built-in map for common Indian couriers, and any other courier is sent as `Other` with its name), `AMAZON_SP_USER_AGENT`.

Approval: the developer profile takes a few days. The restricted role takes 2 to 4 weeks.

### Order notifications queue (optional)

With `AMAZON_SP_SQS_ARN` set, Amazon pushes order changes and the controller reads them every minute. Without it, orders arrive by the 15-minute poll only; the poll stays on either way.

1. **Create a standard SQS queue** (not FIFO) named `jeffi-amazon-order-changes`, in the platform's AWS account, with SSE-SQS encryption. With a KMS key instead, the principal below also needs `kms:GenerateDataKey` and `kms:Decrypt`. A dead-letter queue is optional.
2. **Add this access policy** to the queue, which lets Amazon's SP-API account write to it (fill in region and account):

   ```json
   {
     "Version": "2012-10-17",
     "Statement": [{
       "Sid": "AmazonSpApi",
       "Effect": "Allow",
       "Principal": { "AWS": "arn:aws:iam::437568002678:root" },
       "Action": ["sqs:SendMessage", "sqs:GetQueueAttributes"],
       "Resource": "arn:aws:sqs:<region>:<account>:jeffi-amazon-order-changes"
     }]
   }
   ```

3. **Let the controller read it:** `bash infra/deploy/azure/irsa/aws-roles.sh` (dry run), then `--apply`. The statement is in `infra/deploy/azure/irsa/policies/controller.json`.
4. **Set the ARN:** `infra/scripts/set-secret.sh AMAZON_SP_SQS_ARN`, then `bash infra/deploy/azure/kv-sync.sh` (dry run), then `--apply`.

Each store's seller is subscribed on its next order import, using the Inventory and Order Tracking role. A seller whose app already sends order changes elsewhere is left alone, and the import run says so. Check one live message after setup: the code expects the notification as the whole message body.

## 3. Pinterest

Keys: `PINTEREST_APP_ID` and `PINTEREST_APP_SECRET`.

1. Go to developers.pinterest.com, then My apps, then Connect app. Use a Pinterest **business** account.
2. Add the redirect URI `https://admin.jeffistores.in/api/admin/social/network/callback`, plus the localhost one.
3. The scopes requested are `boards:read`, `pins:read`, `pins:write` and `user_accounts:read`.
4. New apps start with **Trial access**: pins are created but only visible to you. Request **Standard access** with a short screen recording of connecting and posting from the Social Posts page.

Approval: Trial is immediate. Standard takes about 1 to 2 weeks.

## 4. LinkedIn (company page posting)

Keys: `LINKEDIN_CLIENT_ID` and `LINKEDIN_CLIENT_SECRET`.

1. **Create the app** at linkedin.com/developers, then Create app. Link it to the Jeffi Stores **company page**, and have a page admin verify the association.
2. **Products tab:** request **Community Management API**. It needs the company to be a legal entity and a short use-case form.
3. **Auth tab:** add the redirect URL `https://admin.jeffistores.in/api/admin/social/network/callback`.
4. The scopes requested are `r_organization_social`, `w_organization_social` and `rw_organization_admin`.
5. The person connecting must be an admin of the page they post to.

Approval: the Community Management API takes 1 to 4 weeks and is the slowest of these.

## 5. X (Twitter)

Keys: `X_CLIENT_ID` and `X_CLIENT_SECRET`.

1. **Subscribe and set up the app.** At developer.x.com, subscribe to the **Basic** tier (paid, monthly), which posting needs. Create a project and an app inside it.
2. **User authentication settings:**
   - OAuth 2.0 on
   - Type of app: Web App (confidential client)
   - Permissions: Read and write
   - Callback URI: `https://admin.jeffistores.in/api/admin/social/network/callback`
   - Website: `https://jeffistores.in`
3. Copy the **OAuth 2.0** Client ID and Client Secret, not the API key and secret.
4. The scopes requested are `tweet.read`, `tweet.write`, `users.read`, `media.write` and `offline.access`.

Approval: instant once paid. Basic has a monthly post cap, so watch it if many stores post.

## 6. Meta app (Social Posts, Meta Ads and the Conversions API)

Keys: `META_APP_ID` and `META_APP_SECRET`. Optional: `META_LOGIN_CONFIG_ID` and `META_ADS_LOGIN_CONFIG_ID` (Business-type apps), `META_GRAPH_VERSION` (default `v27.0`). Stored tokens are encrypted with `SOCIAL_TOKEN_ENC_KEY`.

One app serves two sign-ins: Social Posts (a Facebook Page and its Instagram account) and Meta Ads. Stores can use their own Meta app instead (below).

1. **Create the app.** At developers.facebook.com, go to My Apps, then Create app, and link it to the Jeffi Stores business portfolio. Pick the Business type (Facebook Login for Business). A classic app with Facebook Login also works.
2. **App settings, then Basic:**
   - App domains: `jeffistores.in`
   - Privacy Policy URL: `https://jeffistores.in/legal/privacy-policy`, and the Terms of Service URL
   - Category, icon and contact email
3. **Facebook Login settings.** Turn on Client OAuth login, Web OAuth login, Enforce HTTPS and Strict mode. Add four Valid OAuth Redirect URIs:
   - `https://admin.jeffistores.in/api/admin/social/callback`
   - `https://admin.jeffistores.in/api/admin/integrations/meta-ads/callback`
   - `http://localhost:3000/api/admin/social/callback`
   - `http://localhost:3000/api/admin/integrations/meta-ads/callback`
4. **Removal callbacks.** These run in storefront-service on the platform host and delete the stored Meta tokens of the Facebook user who removed the app:
   - Deauthorize callback URL: `https://jeffistores.in/api/meta/deauthorize`
   - Data Deletion Request URL: `https://jeffistores.in/api/meta/data-deletion`. It answers with a confirmation code and a status page at `/meta/data-deletion?code=...`.
5. **Business-type app only: two Facebook Login for Business configurations.** Under Facebook Login for Business, then Configurations, create one per sign-in with a user access token:
   - Social Posts: `pages_show_list`, `pages_manage_posts`, `pages_read_engagement`, `pages_read_user_content`, `pages_manage_engagement`, `read_insights`, `instagram_basic`, `instagram_content_publish`, `instagram_manage_insights`, `instagram_manage_comments`, `business_management`. Its ID goes into `META_LOGIN_CONFIG_ID`.
   - Meta Ads: `ads_read`, `ads_management`, `business_management`. Its ID goes into `META_ADS_LOGIN_CONFIG_ID`.

   With a configuration ID set, the sign-in sends `config_id` instead of a scope list. Classic apps leave both blank.
6. **Products.** Add Marketing API (for Meta Ads and the Conversions API) and Instagram (Instagram API with Facebook Login).
7. **Business Verification.** In Meta Business Suite, open Settings, then Security Center, and verify the business with the GST certificate or registration documents. Verify the `jeffistores.in` domain under Brand safety too. Advanced Access needs this.
8. **App Review.** Under App Review, then Permissions and Features, request Advanced Access for every permission in step 5. For each one:
   - describe the use: stores connect their own Page, Instagram account and ad account, and the platform posts, reads insights, answers comments and manages ads for them;
   - attach a screencast: connect from Social Posts, pick the Page, publish a post, open insights and reply in the inbox; for ads, connect from Meta Ads, pick the ad account and pause a campaign;
   - give the reviewers a working test store login.
9. **After approval:** switch the app to Live, then put `META_APP_ID` and `META_APP_SECRET` (and any configuration IDs) in `jeffi/production`. The next release copies them to `jeffi/store`.

Approval: Business Verification usually takes 2 to 10 working days. App Review takes 1 to 3 weeks per submission. Common rejections: a screencast that does not show each permission used end to end, test logins that fail, and a privacy policy that does not explain data deletion.

Connections made before the insights and comments permissions were requested show "Reconnect to enable insights and comments" on Social Posts until the store signs in again.

### A store's own Meta app

1. The store creates its own app under its own business, as in steps 1 to 6.
2. In the admin, it opens Social Posts, then Configure, then the Meta card, then "Use your own Meta app". The same section is in the Meta Ads gear. It lists the two redirect URIs to register and the removal callback URLs. The callback URLs carry `?app=<app id>` so the store's own secret is used.
3. It pastes the App ID and App Secret, plus the configuration IDs for a Business-type app, and presses Verify and save. The admin checks them by fetching an app access token from Meta.
4. It connects with Facebook again. Social Posts and Meta Ads now sign in with its app; Remove switches back to the platform app, and existing connections keep working.

A store's own app needs no App Review while only people with a role on the app (admins, developers, testers) sign in with it, which covers a store connecting its own Pages and ad accounts.

## 7. Flipkart partner app (seller sign-in)

Keys: `FLIPKART_APP_ID` and `FLIPKART_APP_SECRET`. Flipkart forbids sellers sharing a self-access app with a third party, so hosted stores need this.

1. Register as an **API Partner** at the [Flipkart Partner Dashboard](https://partners.flipkart.com/landing/home-page?redirect_url=/) with the company details.
2. Profile, then Manage API Access, then Create Application, with the redirect URI `https://admin.jeffistores.in/api/admin/flipkart/oauth/callback` (https only).
3. Put the two keys in `jeffi/production`.
4. Sign in with one seller account (turn on automatic invoicing in Seller Hub first) and run a pack, ready-to-dispatch, manifest and cancel before offering it to stores.

Approval: partner verification takes about 3 days. Order notifications are a separate Seller Hub ticket (VAPT and NDA certificates) and are optional, since the sync job polls.

---

## Approvals that need no new keys

### Google Business Profile and YouTube Shorts

These reuse `GOOGLE_OAUTH_CLIENT_ID` and `GOOGLE_OAUTH_CLIENT_SECRET`.

1. In Google Cloud Console, open the project that owns the OAuth client:
   - Enable the **YouTube Data API v3**.
   - For Business Profile, request access through the GBP API access form (Business Profile APIs, "Request access"), then enable the **My Business** APIs it unlocks.
2. Under OAuth consent screen, then Scopes, add:
   - `https://www.googleapis.com/auth/business.manage`
   - `https://www.googleapis.com/auth/youtube.upload`
   - `https://www.googleapis.com/auth/youtube.readonly`
   - `https://www.googleapis.com/auth/youtube.force-ssl`
3. Under Credentials, then the OAuth client, add the redirect URI `https://admin.jeffistores.in/api/admin/social/network/callback`.
4. Submit for **verification**. The YouTube scopes are sensitive and need a demo video of the flow.
5. YouTube's default quota allows about 6 uploads a day. Request more in the console if needed.

Approval: GBP access takes about 1 to 2 weeks. Scope verification takes 2 to 6 weeks.

### Google Merchant (testco)

Pick Jeffi's main Merchant Center account, which has a verified homepage, for the testco connection. The current one, 5761019346, has an unverified homepage, so registration fails.

## Checklist

- [ ] Amazon Ads API: security profile created, access requested
- [ ] SP-API public app: profile, roles, app client, redirect URI
- [ ] Pinterest app: Standard access requested
- [ ] Flipkart partner app: API Partner verified, application created, live pack and dispatch checked
- [ ] LinkedIn app: page verified, Community Management API requested
- [ ] X: Basic tier, OAuth 2.0 client
- [ ] Google Cloud: YouTube API on, GBP access form, scopes added, verification submitted
- [ ] Meta app: redirect URIs, removal callbacks, login configurations (Business-type), Business Verification, App Review for the Social and Ads permissions
- [ ] `META_APP_ID` / `META_APP_SECRET` in `jeffi/production`
- [ ] Keys added to local `.env.local` and to the production secret
- [ ] Each network connected once on testco from Social Posts, then Accounts
