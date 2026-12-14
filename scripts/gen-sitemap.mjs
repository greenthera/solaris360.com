// Postbuild:
//  1. clean every built HTML head — charset first, drop the template's stale
//     SEO tags (react-helmet-async owns the per-route ones), drop auto image
//     preloads that compete with the real LCP hint, inline the app CSS
//  2. generate sitemap.xml + robots.txt (into dist/ and public/)
//  3. write meta-refresh stubs for the old WordPress URLs
//  4. copy the self-hosted fonts' OFL licences into dist/assets
import { readdirSync, statSync, writeFileSync, readFileSync, mkdirSync, copyFileSync, existsSync } from 'node:fs'
import { join, relative } from 'node:path'

const DIST = 'dist'
const ORIGIN = 'https://solaris360.com' // keep in step with company.domain
// vite `base` as built (e.g. "/solaris360.com/" on GitHub Pages, "/" on the apex domain)
const BASE =
  readFileSync(join(DIST, 'index.html'), 'utf8').match(/src="([^"]*\/)assets\/app-[^"]*\.js"/)?.[1] ?? '/'

/* ---------------------------------------------------------------- *
 * 1. Clean HTML heads
 * ---------------------------------------------------------------- */
function cleanHtml(file) {
  let h = readFileSync(file, 'utf8')
  const headStart = h.indexOf('<head>') + 6
  const headEnd = h.indexOf('</head>')
  if (headStart < 6 || headEnd < 0) return
  let head = h.slice(headStart, headEnd)

  // drop the template's (non data-rh) SEO tags — helmet emits the route ones
  head = head
    .replace(/<title>[^<]*<\/title>/i, '')
    .replace(/<meta(?![^>]*data-rh)[^>]*name="description"[^>]*>/gi, '')
    .replace(/<link(?![^>]*data-rh)[^>]*rel="canonical"[^>]*>/gi, '')
    .replace(/<meta(?![^>]*data-rh)[^>]*property="og:[^"]*"[^>]*>/gi, '')
    .replace(/<meta(?![^>]*data-rh)[^>]*name="twitter:[^"]*"[^>]*>/gi, '')
    // auto image preloads for statically-imported below-fold images
    .replace(/<link[^>]*rel="preload"[^>]*as="image"(?![^>]*data-rh)[^>]*>/gi, '')
    // route-chunk modulepreloads: not needed to paint, and they compete with it
    .replace(/<link rel="modulepreload"[^>]*>/gi, '')
    // any stray charset — we re-add it first
    .replace(/<meta[^>]*charset[^>]*>/gi, '')
    // inline the app stylesheet (~15 KB gzipped, one file for the whole site):
    // first paint no longer waits on a second request, which was most of mobile LCP
    .replace(
      /<link rel="stylesheet"[^>]*href="[^"]*\/assets\/([^"]*\.css)"[^>]*>/i,
      (m, css) => `<style>${readFileSync(join(DIST, 'assets', css), 'utf8')}</style>`,
    )

  // Google Tag Manager must be as high in <head> as possible (helmet's per-route
  // tags are emitted ahead of the template's), so hoist it to just after charset -
  // preceded by the Consent Mode defaults, which must run before GTM
  const hoist = (re) => {
    let block = ''
    head = head.replace(re, (m) => {
      block = m
      return ''
    })
    return block
  }
  const consent = hoist(/<!-- Consent defaults[\s\S]*?<!-- End Consent defaults -->/)
  const gtm = hoist(/<!-- Google Tag Manager -->[\s\S]*?<!-- End Google Tag Manager -->/)

  head = `<meta charset="utf-8">${consent}${gtm}${head.trim()}`
  writeFileSync(file, h.slice(0, headStart) + head + h.slice(headEnd))
}

// old solaris360.com path -> new path
const REDIRECTS = {
  'about-us': '/about/',
  'roi-calculater': '/roi-calculator/',
  'contact-us2': '/contact/',
  'privacy-policy-2': '/privacy/',
  'terms-and-conditions': '/terms/',
  'return-cancellation-policy': '/returns/',
  'shipping-transportation-policy': '/shipping/',
  Home: '/', // old homepage URL (case-sensitive on GitHub Pages)

  // old WooCommerce shop URLs reported as 404 in Search Console -> closest page
  shop: '/',
  'product/vikram-72-cells-poly-si-pv-module': '/solar-pv-system/',
  'product/solar-pv-module-144-cells-monocrystalline-monofacial-half-cut-monoperc-monogap': '/solar-pv-system/',
  'product-category/pv-module': '/solar-pv-system/',
  'product/three-phase-inverter': '/solar-pv-system/',
  'product-category/inverter': '/solar-pv-system/',
  'product/solar-cleaning-sprinkler-system': '/epc-services/',
  'product/3-in-1-solar-cleaning-mop-3': '/epc-services/',
  'product/frontier-digital-timer-programmable-time-switch-with-lcd-4-pin': '/epc-services/',
  'product-category/cleaning-system-products/timer': '/epc-services/',
  'product-category/cleaning-system-products/brush-only': '/epc-services/',
  'product/common-solar-plant-insurance/feed': '/warranty/',
  'product-category/solar-lights': '/',
  'product-category/solar-lights/street-lights': '/',
  'product-category/solar-lights/torch': '/',
  'product-category/e-cycle': '/',

  // old pages still in Google's index (Search Console "Indexed pages") -> closest page
  news: '/',
  blog: '/',
  'stability-certificate': '/epc-services/',
  'shadow-analysis': '/epc-services/',
  'product-tag/solar-sprinkler': '/epc-services/',
  'product-tag/street-light': '/',
  'product-category/cleaning-system-products': '/epc-services/',
  'product-category/cleaning-system-products/nano-coating': '/epc-services/',
  'product-category/cleaning-system-products/submersible-pump': '/epc-services/',
  'product-category/cleaning-system-products/sprinkler-set': '/epc-services/',
  'product/all-in-one-solar-street-light-set-without-poll': '/',
  'product/e-cycle-hero-lectro': '/',
  'product/singlephase-inv': '/solar-pv-system/',
  'product/common-solar-plant-insurance': '/warranty/',
  'product-category/plant-insurance': '/warranty/',
  'product-category/solar-lights/lantern': '/',
}
for (const [oldPath, page] of Object.entries(REDIRECTS)) {
  const dest = BASE + page.slice(1)
  const dir = join(DIST, oldPath)
  // never replace a real page with a redirect
  if (existsSync(join(dir, 'index.html'))) throw new Error(`Redirect would overwrite a real page: /${oldPath}/`)
  mkdirSync(dir, { recursive: true })
  writeFileSync(
    join(dir, 'index.html'),
    `<!doctype html><html lang="en"><head><meta charset="utf-8">` +
      `<link rel="canonical" href="${ORIGIN}${page}">` +
      `<meta http-equiv="refresh" content="0; url=${dest}">` +
      `<title>Moved</title></head><body>` +
      `<p>This page has moved to <a href="${dest}">${dest}</a>.</p>` +
      `<script>location.replace(${JSON.stringify(dest)})</script></body></html>\n`,
  )
}

const urls = []
function walk(dir) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    const st = statSync(full)
    if (st.isDirectory()) {
      if (name === 'assets' || Object.hasOwn(REDIRECTS, relative(DIST, full).replace(/\\/g, '/'))) continue
      walk(full)
    } else if (name === 'index.html') {
      cleanHtml(full)
      const rel = relative(DIST, dir).replace(/\\/g, '/')
      urls.push(rel ? `/${rel}/` : '/')
    } else if (name.endsWith('.html')) {
      cleanHtml(full)
      if (name !== '404.html') {
        const rel = relative(DIST, full).replace(/\\/g, '/').replace(/\.html$/, '/')
        urls.push(`/${rel}`)
      }
    }
  }
}
walk(DIST)

const uniq = [...new Set(urls)].sort()
const body = uniq
  .map((u) => `  <url><loc>${ORIGIN}${u}</loc><changefreq>monthly</changefreq></url>`)
  .join('\n')

const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`
const robots = `User-agent: *\nAllow: /\n\nSitemap: ${ORIGIN}/sitemap.xml\n`

// dist/ is what gets deployed; public/ keeps a committed copy in sync with the routes
for (const dir of [DIST, 'public']) {
  writeFileSync(join(dir, 'sitemap.xml'), sitemap)
  writeFileSync(join(dir, 'robots.txt'), robots)
}

console.log(`[sitemap] ${uniq.length} URLs written`)

// every sitemap page needs its share image (Seo.tsx points og:image at /og/<slug>.jpg)
const missingOg = uniq
  .map((u) => (u === '/' ? 'home' : u.replace(/^\/|\/$/g, '')))
  .filter((slug) => !existsSync(join(DIST, 'og', `${slug}.jpg`)))
if (missingOg.length) console.warn(`[og] missing share images - run npm run og: ${missingOg.join(', ')}`)

// SIL OFL 1.1: ship each self-hosted font's licence alongside the built font files
const FONTS = 'src/assets/fonts'
const licences = readdirSync(FONTS).filter((f) => f.endsWith('-OFL.txt'))
for (const f of licences) copyFileSync(join(FONTS, f), join(DIST, 'assets', f))
console.log(`[fonts] ${licences.length} OFL licences copied`)
