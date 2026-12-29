// Shared Next config for every app (controller, storefront, admin, business). Each app's next.config.js
// calls baseConfig with its name and adds what only its routes need (tracing includes, redirects, headers).
const os = require('os')
const path = require('path')
const { cacheHeaders } = require('./next.cache-headers')

const ROOT = path.join(__dirname, '../../..')

// A deployment under another domain and CDN (the test store, infra/deploy/test-store) swaps its own into the hosts written
// below at build time; live builds set neither, so nothing changes there.
const ROOT_DOMAIN = process.env.PLATFORM_ROOT_DOMAIN || 'jeffistores.in'
const CDN_HOST = (process.env.PLATFORM_ROOT_DOMAIN && process.env.CLOUDFRONT_URL?.replace(/^https:\/\/|\/.*$/g, '')) || 'dm9rri2wgl1e.cloudfront.net'
const own = s => s.replaceAll('jeffistores.in', ROOT_DOMAIN).replaceAll('dm9rri2wgl1e.cloudfront.net', CDN_HOST)

const ALLOWED_ORIGINS = [
  'https://jeffistores.in',
  'https://www.jeffistores.in',
  'https://admin.jeffistores.in',
  'https://invoice.jeffistores.in',
  'https://business.jeffistores.in',
]
  .map(own)
  .join(' ')

// Private vault bucket (presigned uploads, media streams, PDF fetches). Baked in at build time.
const VAULT_BUCKET = process.env.VAULT_S3_BUCKET || 'jeffi-stores-vault'
const VAULT_ORIGINS = `https://${VAULT_BUCKET}.s3.us-east-1.amazonaws.com https://${VAULT_BUCKET}.s3.amazonaws.com`

// Public media (CloudFront for the platform bucket, tenant buckets addressed directly): the same hosts
// img-src allows, for <video> playback. Admin video uploads PUT straight to the bucket (presigned).
const MEDIA_ORIGINS = 'https://dm9rri2wgl1e.cloudfront.net https://*.amazonaws.com'
const S3_UPLOAD_ORIGINS = 'https://*.s3.us-east-1.amazonaws.com https://*.s3.amazonaws.com'

// Google AdSense (ad script, ad frames, reporting pings) on storefronts that show ads.
const ADSENSE_SCRIPT =
  'https://pagead2.googlesyndication.com https://tpc.googlesyndication.com https://*.googlesyndication.com https://*.adtrafficquality.google https://www.googletagservices.com https://adservice.google.com https://adservice.google.co.in https://fundingchoicesmessages.google.com'
const ADSENSE_FRAME =
  'https://*.googlesyndication.com https://*.doubleclick.net https://*.adtrafficquality.google https://www.google.com https://fundingchoicesmessages.google.com'
const ADSENSE_CONNECT =
  'https://*.googlesyndication.com https://*.doubleclick.net https://*.adtrafficquality.google https://adservice.google.com https://adservice.google.co.in https://fundingchoicesmessages.google.com'
const ADSENSE_IMG = 'https://*.googlesyndication.com https://*.doubleclick.net https://*.adtrafficquality.google https://*.gstatic.com'

// The admin's homepage preview frames the store's page (its own host: {slug}. beside admin-{slug}., and
// localhost:3000 beside admin.localhost:3000 behind the dev router). Only the platform's hosts, never *.
const PREVIEW_FRAME = "'self' https://jeffistores.in https://*.jeffistores.in"
// Local hosts frame each other in development, and on a *.localhost host in a production build (CI's browser
// tests); a visitor's browser never sends a localhost Host to the live site.
const LOCAL_FRAME = 'http://localhost:* http://*.localhost:*'

const cspFor = local => [
  "default-src 'self' https://*.jeffistores.in",
  `script-src 'self' 'unsafe-inline' 'unsafe-eval' https://*.jeffistores.in https://*.razorpay.com https://accounts.google.com https://maps.googleapis.com https://www.googletagmanager.com https://www.googleadservices.com https://googleads.g.doubleclick.net https://www.google.com https://dm9rri2wgl1e.cloudfront.net https://connect.facebook.net ${ADSENSE_SCRIPT}`,
  "style-src 'self' 'unsafe-inline' https://*.jeffistores.in https://fonts.googleapis.com https://maps.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  `connect-src 'self' https://*.jeffistores.in https://*.razorpay.com https://accounts.google.com https://oauth2.googleapis.com https://maps.googleapis.com https://dm9rri2wgl1e.cloudfront.net https://www.google-analytics.com https://analytics.google.com https://www.googletagmanager.com https://www.merchant-center-analytics.goog https://www.googleadservices.com https://googleads.g.doubleclick.net https://www.google.com https://pagead2.googlesyndication.com https://td.doubleclick.net https://*.google-analytics.com https://*.analytics.google.com https://graph.facebook.com https://www.facebook.com https://web.facebook.com ${VAULT_ORIGINS} ${S3_UPLOAD_ORIGINS} ${ADSENSE_CONNECT}`,
  `media-src 'self' blob: ${MEDIA_ORIGINS} ${VAULT_ORIGINS}`,
  `img-src 'self' data: blob: https://*.jeffistores.in https://i.ytimg.com https://i.vimeocdn.com https://*.razorpay.com https://dm9rri2wgl1e.cloudfront.net https://*.amazonaws.com https://lh3.googleusercontent.com https://maps.gstatic.com https://maps.googleapis.com https://www.google-analytics.com https://www.googletagmanager.com https://www.googleadservices.com https://googleads.g.doubleclick.net https://www.google.com https://www.google.co.in https://td.doubleclick.net https://*.fbcdn.net ${ADSENSE_IMG}`,
  `frame-src data: ${PREVIEW_FRAME}${local ? ` ${LOCAL_FRAME}` : ''} https://www.youtube-nocookie.com https://player.vimeo.com https://*.razorpay.com https://accounts.google.com https://www.googletagmanager.com https://td.doubleclick.net https://www.facebook.com https://web.facebook.com ${ADSENSE_FRAME}`,
  // Protected Audience (remarketing) ads render in fenced frames, which Chrome loads only when https: is allowed.
  'fenced-frame-src https:',
  'child-src https://*.razorpay.com blob:',
  "worker-src 'self' blob: https://dm9rri2wgl1e.cloudfront.net",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self' https://*.jeffistores.in",
].join('; ')
const CSP = own(cspFor(process.env.NODE_ENV !== 'production'))
const LOCAL_CSP = own(cspFor(true))
// The Showcase editor's photo search shows the libraries' own small copies; a chosen photo is copied to our bucket.
const STOCK_IMG = 'https://images.pexels.com https://pixabay.com https://cdn.pixabay.com'
// A Showcase page's map (the BusinessMap part) frames Google's map of the business's place: only in the apps that show
// Showcase pages (the site itself, and the builder's preview in the controller).
const MAP_FRAME = 'https://www.google.com/maps https://www.google.com/maps/'
const showsShowcase = app => app === 'showcase' || app === 'controller'
const forApp = (app, csp) => {
  const framed = showsShowcase(app) ? csp.replace('frame-src data:', `frame-src data: ${MAP_FRAME}`) : csp
  return app === 'controller' ? framed.replace("img-src 'self'", `img-src 'self' ${STOCK_IMG}`) : framed
}

// Vault hosts (vault. / vault-{slug}.) get a locked-down policy: no eval, no third-party scripts,
// no framing, network limited to self + the vault bucket.
const VAULT_HOST_RE = `vault(-[a-z0-9-]+)?\\.${ROOT_DOMAIN.replaceAll('.', '\\.')}`
const VAULT_CSP = own([
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  `connect-src 'self' ${VAULT_ORIGINS}`,
  `media-src 'self' blob: ${VAULT_ORIGINS}`,
  `img-src 'self' data: blob: https://dm9rri2wgl1e.cloudfront.net https://*.amazonaws.com ${VAULT_ORIGINS}`,
  "worker-src 'self' blob:",
  "frame-src 'none'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; '))

// What Next holds of a request body while middleware runs: just over the largest upload (lib/shared/upload-limits.ts).
const UPLOAD_BUFFER_BYTES = (require('./src/lib/shared/upload-limits.json').uploadMb + 1) * 1024 * 1024

// Storefront photo resizing (/_next/image). The client helper (lib/shared/image-url.ts) reads the
// same JSON, so it only rewrites URLs this list allows; the env adds this deployment's CDN and bucket.
const IMAGE_OPT = require('./src/lib/shared/image-optimizer.json')
const hostOf = u => {
  try {
    return new URL(u).hostname
  } catch {
    return null
  }
}
const IMAGE_HOSTS = [
  ...new Set(
    [
      ...IMAGE_OPT.hosts,
      hostOf(process.env.CLOUDFRONT_URL),
      process.env.S3_BUCKET_NAME && `${process.env.S3_BUCKET_NAME}.s3.${process.env.AWS_REGION || 'us-east-1'}.amazonaws.com`,
    ].filter(Boolean)
  ),
]

// Turbopack dev only (builds use webpack). pg's ESM entry loads async, which makes every module above db.ts async, and Next
// 15.5 leaves some of their importers sync: "resolveSession is not a function" (fixed in 16.1). Its CommonJS entry is
// sync. The alias goes through a file of ours: one straight into pg's folder still ends at the ESM entry.
const PG_CJS = '../infra/shared/store-core/src/lib/shared/pg-cjs.js'

/** @param {{ app: 'controller' | 'storefront' | 'admin' | 'business', headers?: object[] }} opts */
function baseConfig({ app, headers = [] }) {
  return {
    output: 'standalone',
    // The apps live in <app>/; packages and node_modules sit at the repo root.
    outputFileTracingRoot: ROOT,
    // The cert helpers write client-key.pem into a temp dir nft can't resolve, so it globbed the repo for it
    // (certs/, other apps' standalone output) and each local build nested deeper. Paths are app-relative.
    outputFileTracingExcludes: { '*': ['../**/client-key.pem', '../**/.next/standalone/**'] },
    turbopack: { root: ROOT, resolveAlias: { pg: PG_CJS } },
    ...(process.env.NEXT_DIST_DIR ? { distDir: process.env.NEXT_DIST_DIR } : {}),
    reactStrictMode: true,
    devIndicators: false,
    // The test store's box builds in 14 GB, so lint and types are left to the pipeline there (infra/deploy/test-store).
    ...(process.env.NEXT_BUILD_CHECKS === 'off' ? { eslint: { ignoreDuringBuilds: true }, typescript: { ignoreBuildErrors: true } } : {}),
    experimental: {
      // Shared code is TS in infra/shared/store-core, outside the app directory.
      externalDir: true,
      middlewareClientMaxBodySize: UPLOAD_BUFFER_BYTES,
      // Loading every admin page at start takes 950 MB, more than a store's admin pod has (compute/presets.ts).
      preloadEntriesOnStart: app !== 'admin',
      // The admin's build passed 8 GB of heap. Each compiler gets a process of its own, as Next does by itself where no
      // webpack() is set (ours keeps nothing between them), and equal strings are held once.
      webpackBuildWorker: true,
      webpackMemoryOptimizations: true,
      // The step after it loads every page in a process per core, 300 MB each: 9 GB on the test store's box.
      cpus: Math.min(8, Math.max(1, os.cpus().length - 1)),
    },
    env: { JEFFI_APP: app },
    // /_next/ is the storefront's on every host; the other apps load their build output under /_<app>, which
    // the ingress and the dev router strip (ASSET_PREFIX in src/lib/service-routing.ts). Images stay on
    // /_next/image: the storefront's optimizer, which holds public/.
    ...(app === 'storefront' ? {} : { assetPrefix: `/_${app}` }),
    // Bundled, pdfjs can't find its worker ("pdf.worker.mjs" missing); @napi-rs/canvas is native. QuickJS inlines its
    // WASM as a string that the minifier turns into a template with octal escapes, which then fails to parse.
    serverExternalPackages: ['pdfkit', 'ioredis', 'pg', 'pdfjs-dist', '@napi-rs/canvas', 'tailwindcss', 'pptxgenjs', '@jitl/quickjs-singlefile-cjs-release-sync', 'quickjs-emscripten-core'],
    images: {
      remotePatterns: IMAGE_HOSTS.map(hostname => ({ protocol: 'https', hostname })),
      deviceSizes: IMAGE_OPT.deviceSizes,
      imageSizes: IMAGE_OPT.imageSizes,
      qualities: [IMAGE_OPT.quality, 75],
      // WebP only: AVIF costs several times the CPU to encode and the node has one small vCPU.
      formats: ['image/webp'],
      // Uploads never change in place (keys carry a timestamp/uuid), so a resized copy never goes stale.
      minimumCacheTTL: 60 * 60 * 24 * 365,
      maximumDiskCacheSize: 256 * 1024 * 1024,
    },
    async headers() {
      // Workflow form and chat pages (controller) send a stricter CSP of their own: no script, or one nonce script.
      const pages = '/((?!api/webhooks/outreach-workflows/form|api/webhooks/outreach-workflows/chat).*)'
      return [
        {
          source: pages,
          // public.<domain> is public-api-service (proxied through Next only in dev); it sets its own headers.
          missing: [{ type: 'host', value: 'public\\..*' }],
          headers: [{ key: 'Content-Security-Policy', value: forApp(app, CSP) }],
        },
        {
          source: pages,
          has: [{ type: 'host', value: '(?:.+\\.)?localhost' }],
          missing: [{ type: 'host', value: 'public\\..*' }],
          headers: [{ key: 'Content-Security-Policy', value: forApp(app, LOCAL_CSP) }],
        },
        ...cacheHeaders(app),
        ...headers,
      ]
    },
    webpack(config, { isServer, dev }) {
      // webpack holds all it compiled until the end to write it to its cache: gigabytes on the admin, and an image build
      // (infra/deploy/next-app.Dockerfile) throws that cache away.
      if (!dev && process.env.NEXT_BUILD_CACHE === 'off') config.cache = false
      if (!isServer) {
        const ioredisStub = path.join(__dirname, 'src/lib/shared/ioredis-stub.js')
        if (!config.resolve) config.resolve = {}
        if (!config.resolve.alias) config.resolve.alias = {}
        config.resolve.alias['ioredis'] = ioredisStub
      } else {
        const existingExternals = config.externals || []
        config.externals = [
          ...(Array.isArray(existingExternals) ? existingExternals : [existingExternals]),
          function (context, request, callback) {
            if (request === 'ioredis' || request.startsWith('ioredis/')) {
              return callback(null, 'commonjs ' + request)
            }
            callback()
          },
        ]
      }
      return config
    },
  }
}

// next-intl reads each app's src/i18n/request.ts. Its plugin checks that path against the working directory
// under Turbopack (the repo root here, so it would not be found): that alias is set by hand instead.
const I18N_REQUEST = './src/i18n/request.ts'
function withI18n(config) {
  if (!process.env.TURBOPACK) return require('next-intl/plugin')(I18N_REQUEST)(config)
  const turbopack = config.turbopack || {}
  return { ...config, turbopack: { ...turbopack, resolveAlias: { ...turbopack.resolveAlias, 'next-intl/config': I18N_REQUEST } } }
}

module.exports = { baseConfig, withI18n, ALLOWED_ORIGINS, VAULT_HOST_RE, VAULT_CSP }
