import { html, raw } from './html.mjs'
import { ASSET_VERSION } from './generated.mjs'
import { seoHead } from './seo.mjs'
import { lineButton } from './line-button.mjs'

// เลย์เอาต์กลางของทุกหน้าที่ Worker เรนเดอร์: แถบเว็บตัวอย่าง, header + เมนู, skip link, ท้ายเว็บ, <head>
// กฎ CSP: ไม่มี style= / <style / inline script / on*= ที่นี่ (มีเทสต์สแกน) — ข้อความทุกตัวผ่าน html`` ที่ escape ให้

// ลิงก์ไปไฟล์ใน public/ ที่เปลี่ยนเนื้อหาได้ (css/js): ต่อ ?v=<แฮช> เพื่อให้แคช immutable (public/_headers) ไม่ค้างของเก่า
export const assetUrl = (path) => `${path}?v=${ASSET_VERSION}`

export const NAV = [
  { href: '/', label: 'หน้าแรก' },
  { href: '/about', label: 'เกี่ยวกับเรา' },
  { href: '/services', label: 'บริการ' },
  { href: '/articles', label: 'บทความ' },
]

// ต้นทางของเว็บสำหรับ URL แบบเต็ม (og:image, canonical, sitemap ฯลฯ): ใช้ SITE_URL เท่านั้น ห้ามอ่านจาก Host/request.url (แผนข้อ 12) — ย้ายไป src/seo.mjs (ที่เดียว)
export { siteOrigin } from './seo.mjs'

// favicon ครบชุดของโลโก้ C2 (ตามตัวอย่างใน design/README.md) — ไฟล์อยู่ใน public/brand/
const FAVICONS = html`<link rel="icon" type="image/svg+xml" href="/brand/favicon-c2.svg">
<link rel="icon" type="image/svg+xml" href="/brand/favicon-c2-dark.svg" media="(prefers-color-scheme: dark)">
<link rel="icon" type="image/png" sizes="32x32" href="/brand/favicon-c2-32.png">
<link rel="icon" type="image/png" sizes="16x16" href="/brand/favicon-c2-16.png">
<link rel="icon" type="image/png" sizes="32x32" href="/brand/favicon-c2-dark-32.png" media="(prefers-color-scheme: dark)">
<link rel="icon" type="image/png" sizes="16x16" href="/brand/favicon-c2-dark-16.png" media="(prefers-color-scheme: dark)">
<link rel="apple-touch-icon" sizes="180x180" href="/brand/apple-touch-c2-180.png">`

function head(env, s, { title, description, extraCss, extraJs, seo }) {
  return html`<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="theme-color" content="#0B7C75">
${seoHead(env, s, { title, description, seo })}
${FAVICONS}
<link rel="preload" href="/fonts/mho-thai-sans-400.v1.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/fonts/mho-thai-sans-600.v1.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/fonts/mho-thai-sans-700.v1.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${assetUrl('/css/site.css')}">
${extraCss.map((f) => html`<link rel="stylesheet" href="${assetUrl(f)}">`)}
<script src="${assetUrl('/js/boot.js')}"></script>
<script src="${assetUrl('/js/app.js')}" defer></script>
${extraJs.map((f) => html`<script src="${assetUrl(f)}" defer></script>`)}`
}

// path = null (เช่น หน้า 404) -> ไม่มีเมนูไหนถูกไฮไลต์/aria-current
const isCurrent = (path, href) => typeof path === 'string' && (path === href || (href !== '/' && path.startsWith(href + '/')))

function header(path, s) {
  const items = NAV.map((n) => html`<li><a class="nav-link" href="${n.href}"${isCurrent(path, n.href) ? raw(' aria-current="page"') : ''}>${n.label}</a></li>`)
  return html`<header class="site-header">
<div class="container header-inner">
<a class="brand" href="/"><img src="/brand/logo-c2.svg" width="461" height="142" alt="${s['site.name']} ${s['site.name_en']} — กลับหน้าแรก"></a>
<nav class="nav" aria-label="เมนูหลัก">
<input type="checkbox" id="nav-toggle" class="nav-toggle" aria-controls="nav-list" aria-label="เปิดหรือปิดเมนู">
<span class="nav-btn-face" aria-hidden="true"><span class="nav-bars"></span>เมนู</span>
<ul id="nav-list" class="nav-list">
${items}
<li class="nav-cta"><a class="btn btn-primary btn-sm" href="/services">${s['nav.cta']}</a></li>
</ul>
</nav>
</div>
</header>`
}

function footer(s, lineNote = false) {
  return html`<footer class="site-footer on-dark">
<div class="container">
<div class="footer-grid">
<div>
<img class="footer-logo" src="/brand/logo-c2-dark.svg" width="461" height="142" alt="${s['site.name']} ${s['site.name_en']}" loading="lazy" decoding="async">
<p>${s['footer.about']}</p>
</div>
<nav aria-label="ลิงก์ท้ายเว็บ">
<p class="footer-title">เมนู</p>
<ul class="footer-list">
${NAV.map((n) => html`<li><a href="${n.href}">${n.label}</a></li>`)}
</ul>
</nav>
</div>
<div class="footer-emergency">
<p>${s['footer.emergency']}</p>
<a class="btn btn-amber btn-sm" href="tel:1669">โทร 1669</a>
</div>
${lineNote ? html`<p class="footer-note">LINE เป็นเครื่องหมายการค้าของ LY Corporation</p>` : ''}
</div>
</footer>`
}

/**
 * เรนเดอร์หน้าเต็ม
 * @param env        ตัวแปรสภาพแวดล้อมของ Worker
 * @param s          ผลของ getSettings (ข้อความทั้งหมดมาจากที่นี่ แอดมินแก้ได้)
 * @param opts       { title, description, path (ไว้ทำ aria-current; ไม่ส่ง/null = ไม่ไฮไลต์เมนูใด เช่น 404), body (html``), extraCss: ['/css/x.css'], extraJs: ['/js/x.js'] (ไฟล์ภายนอกเท่านั้น — CSP ห้าม inline),
 *                 seo: { canonical (พาธ), ogType, ogTitle, ogImage, article, jsonLd } — ดู seoHead ใน src/seo.mjs; ไม่ส่ง = ไม่มี canonical/JSON-LD (404, หลังบ้าน),
 *                 floatingLine: true = ใส่ปุ่มแชท LINE ลอย (เฉพาะหน้าสาธารณะ — หลังบ้านไม่ส่งค่านี้ จึงไม่มีปุ่ม) }
 */
export function layout(env, s, { title, description = s['site.description'], path = null, body, extraCss = [], extraJs = [], seo = {}, floatingLine = false }) {
  const fab = floatingLine ? lineButton(s) : ''
  return html`<!doctype html>
<html lang="th">
<head>
${head(env, s, { title, description, extraCss, extraJs, seo })}
</head>
<body>
<a class="skip-link" href="#main">ข้ามไปยังเนื้อหาหลัก</a>
<div class="topbar"><p>${s['banner.text']}</p></div>
${header(path, s)}
<main id="main" tabindex="-1">
${body}
</main>
${footer(s, fab !== '')}
${fab}
</body>
</html>`
}
