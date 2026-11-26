// SEO / AEO / GEO (ขั้น 8, แผนข้อ 8.1): URL เต็ม, ตัดข้อความ description, <head> (canonical/hreflang/Open Graph/Twitter), JSON-LD,
// robots.txt, sitemap.xml, llms.txt — ไฟล์เดียวที่ประกอบข้อมูลเหล่านี้ เพื่อให้กฎ escape อยู่ที่เดียว
//
// กฎ escape ตามบริบท (อย่าข้าม):
//   - ค่าที่ลงแอตทริบิวต์/ข้อความ HTML  -> ผ่าน html`` (escape อัตโนมัติ)
//   - ค่าที่ลงใน <script type="application/ld+json"> -> jsonForScript() เท่านั้น (ใช้ผ่าน raw() ที่ renderJsonLd ที่เดียว)
//   - ค่าที่ลง XML (sitemap) -> xmlEscape();  ค่าที่ลง text/plain (robots, llms) -> oneLine() (ตัดตัวควบคุม/ขึ้นบรรทัดใหม่)
// URL เต็มทุกตัวประกอบจาก SITE_URL เท่านั้น (siteOrigin) ห้ามอ่านจาก Host/request.url — ไม่ตั้ง SITE_URL = ไม่ใส่ URL เต็มเลย (ไม่เดา/ไม่ใส่ URL เท็จ)
import { html, raw } from './html.mjs'
import { jsonForScript } from './markdown.mjs'
import { ENABLED_LANGS, DEFAULT_PUBLIC_LANG, OG_LOCALES, langPrefix } from './lang.mjs'

// ---------------------------------------------------------------------------------------------
// URL
// ---------------------------------------------------------------------------------------------
// ต้นทางของเว็บสำหรับ URL แบบเต็ม: ใช้ SITE_URL เท่านั้น; ไม่ตั้ง/รูปแบบผิด/มี userinfo/ไม่ใช่ http(s) = null
export function siteOrigin(env) {
  const v = env?.SITE_URL
  if (typeof v !== 'string' || !v) return null
  try {
    const u = new URL(v)
    if ((u.protocol !== 'https:' && u.protocol !== 'http:') || u.username || u.password) return null
    // https เท่านั้น (canonical/sitemap/og ที่เป็น http ไม่ถูกต้องสำหรับเว็บจริง) — ยกเว้น localhost/127.0.0.1/[::1] ไว้ทดสอบในเครื่อง
    if (u.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)) return null
    return u.origin
  } catch {
    return null
  }
}

// พาธภายในเท่านั้น ("/..." ไม่ใช่ "//") — ไม่ใช่ = null (กันผู้เรียกส่งค่าแปลกเข้ามาประกอบเป็นโฮสต์อื่น)
export function absUrl(env, path) {
  const origin = siteOrigin(env)
  if (!origin || typeof path !== 'string' || !/^\/(?![/\\])/.test(path) || /[\u0000- \u007f"<>\\^`{|}]/.test(path)) return null
  return origin + path
}

export const SITE_LOGO = Object.freeze({ path: '/brand/apple-touch-c2-180.png', width: 180, height: 180 })
// ภาพแชร์เริ่มต้นของเว็บ (design/og-image-c2.png 1200x630 สร้างโดย designer ของทีม -> public/brand ผ่าน build:assets)
export const DEFAULT_OG_IMAGE = Object.freeze({
  path: '/brand/og-image-c2.png', width: 1200, height: 630, type: 'image/png',
  alt: 'โลโก้หมอด่วนและภาพประกอบแชตปรึกษาแพทย์ออนไลน์ (เว็บตัวอย่าง)',
})

// ---------------------------------------------------------------------------------------------
// ข้อความ: ตัดความยาวแบบปลอดภัยกับภาษาไทย
// ---------------------------------------------------------------------------------------------
// ตัวอักษรที่ "ห้ามตัดก่อนมัน" (ต้องติดกับตัวหน้า): เครื่องหมายประกอบ (วรรณยุกต์/สระบน-ล่าง = \p{M}), สระ ะ ำ ๅ, ZWJ
// และ "ห้ามตัดหลัง" สระหน้า เ แ โ ใ ไ (ต้องตามด้วยพยัญชนะ) — ใช้เมื่อไม่มี Intl.Segmenter
const NO_CUT_BEFORE = /^[\p{M}ะำๅ‍]$/u
const NO_CUT_AFTER = /^[เแโใไ‍]$/u

let segmenters
function getSegmenters() {
  if (segmenters === undefined) {
    try {
      segmenters = typeof Intl !== 'undefined' && Intl.Segmenter
        ? { word: new Intl.Segmenter('th', { granularity: 'word' }), grapheme: new Intl.Segmenter('th', { granularity: 'grapheme' }) }
        : null
    } catch {
      segmenters = null
    }
  }
  return segmenters
}

const cpLength = (s) => { let n = 0; for (const _ of s) n++; return n } // eslint-disable-line no-unused-vars

/** ข้อความบรรทัดเดียว: ตัดตัวควบคุม/ตัวขึ้นบรรทัดใหม่ (รวม U+2028/2029) แล้วรวมช่องว่าง */
export const oneLine = (v) => String(v ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim()

/**
 * ตัดข้อความให้ยาวไม่เกิน max ตัวอักษร (นับ code point; รวม "…" ที่ต่อท้าย) โดยไม่ตัดกลางกลุ่มตัวอักษรไทย
 * ใช้ Intl.Segmenter (ตัดที่ขอบคำ ถ้าคำแรกยาวเกินงบ ตัดที่ขอบ grapheme) ถ้าไม่มีให้ถอยตามกฎตัวประกอบข้างบน
 * ข้อความที่ไม่เกิน max คืนตามเดิม (หลังรวมช่องว่าง) ผลลัพธ์เป็นข้อความล้วน — ผู้เรียกต้อง escape ตามบริบท
 */
export function truncateText(input, max = 155, { segmenter = true } = {}) {
  const text = oneLine(input)
  const limit = Math.max(2, Math.floor(Number(max)) || 155)
  const cps = Array.from(text)
  if (cps.length <= limit) return text
  const budget = limit - 1 // เผื่อที่ให้ "…"
  const seg = segmenter ? getSegmenters() : null // segmenter: false = เส้นทางสำรองของรันไทม์ที่ไม่มี Intl.Segmenter (เทสต์ใช้ตรวจ)
  let cut = ''
  if (seg) {
    try {
      const windowText = cps.slice(0, budget + 40).join('')
      let used = 0
      for (const { segment } of seg.word.segment(windowText)) {
        const n = cpLength(segment)
        if (used + n > budget) break
        cut += segment
        used += n
      }
      if (cut.trim() === '') { // คำแรกยาวเกินงบ (เช่น URL ยาว) — ตัดที่ขอบ grapheme แทน
        cut = ''
        used = 0
        for (const { segment } of seg.grapheme.segment(windowText)) {
          const n = cpLength(segment)
          if (used + n > budget) break
          cut += segment
          used += n
        }
      }
    } catch {
      cut = ''
    }
  }
  if (cut.trim() === '') {
    let n = budget
    while (n > 1 && (NO_CUT_BEFORE.test(cps[n]) || NO_CUT_AFTER.test(cps[n - 1]))) n--
    cut = cps.slice(0, n).join('')
  }
  return `${cut.trimEnd()}…`
}

// ---------------------------------------------------------------------------------------------
// วันที่
// ---------------------------------------------------------------------------------------------
const TH_MONTHS = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม']
const MIN_YEAR = 2000

// ISO ที่ "ปกติ": parse ได้ ปี >= 2000 และไม่ล้ำอนาคตเกิน 1 วัน (กันค่าเพี้ยนเข้า JSON-LD/sitemap) — ไม่ผ่าน = null
export function validIso(value, now = new Date()) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(value)) return null
  const d = new Date(value)
  if (Number.isNaN(d.getTime()) || d.getUTCFullYear() < MIN_YEAR || d.getTime() > new Date(now).getTime() + 86400000) return null
  return `${d.toISOString().slice(0, 19)}Z`
}

// วันที่แบบไทย (พ.ศ. เขตเวลา Asia/Bangkok UTC+7) เช่น "18 พฤศจิกายน 2569" — คำนวณเอง ไม่พึ่งข้อมูลโลแคลของรันไทม์
export function thaiDate(value) {
  const iso = validIso(value, new Date(8640000000000000 - 86400000)) // ไม่ตัดอนาคต (ใช้แสดงเท่านั้น)
  if (!iso) return ''
  const d = new Date(new Date(iso).getTime() + 7 * 3600 * 1000)
  return `${d.getUTCDate()} ${TH_MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear() + 543}`
}
// วันที่ (ปฏิทินไทย เขต +7) แบบ YYYY-MM-DD ไว้เทียบว่า "วันเดียวกันไหม"
export const bangkokDay = (value) => {
  const iso = validIso(value, new Date(8640000000000000 - 86400000))
  return iso ? new Date(new Date(iso).getTime() + 7 * 3600 * 1000).toISOString().slice(0, 10) : ''
}

// ---------------------------------------------------------------------------------------------
// <head>: robots / canonical / hreflang / Open Graph / Twitter / JSON-LD
// ---------------------------------------------------------------------------------------------
// fail-safe (L3): เปิดทำดัชนีได้ต้องมีทั้ง SITE_INDEXABLE=1 "และ" SITE_URL ที่ใช้ได้ — ไม่มี SITE_URL = ไม่มี canonical/sitemap ที่ถูกต้อง จึงถือเป็น noindex ทั้ง meta/header/robots
export const isIndexable = (env) => env?.SITE_INDEXABLE === '1' && siteOrigin(env) !== null

// hreflang: ทุกภาษาที่เปิดใช้ + x-default (= ไทย) ชี้หน้าเดียวกันของแต่ละภาษา — ตอนนี้เปิดไทยภาษาเดียว (ENABLED_LANGS) จึงได้ th + x-default ชี้ตัวเอง
export function alternateLinks(env, canonicalPath, langs = ENABLED_LANGS) {
  const out = []
  for (const lang of langs) {
    const href = absUrl(env, `${langPrefix(lang)}${canonicalPath}`)
    if (href) out.push({ hreflang: lang, href })
  }
  const def = out.find((l) => l.hreflang === DEFAULT_PUBLIC_LANG)
  if (def) out.push({ hreflang: 'x-default', href: def.href })
  return out
}

/**
 * ส่วน SEO ของ <head> (ต่อจาก <title>): คืน html`` ที่ escape แล้ว
 * seo = { canonical: พาธ (ขึ้นต้น /) | null, ogType, ogTitle, ogImage: {path|url, width, height, alt, type} | null, article: {published, modified, section}, jsonLd: [node] }
 */
export function seoHead(env, s, { title, description, seo = {} }) {
  const origin = siteOrigin(env)
  const canonical = seo.canonical ? absUrl(env, seo.canonical) : null
  const image = origin ? (seo.ogImage === undefined ? DEFAULT_OG_IMAGE : seo.ogImage) : null
  const imageUrl = image ? (image.url ?? absUrl(env, image.path)) : null
  const ogTitle = seo.ogTitle ?? title
  const art = seo.article
  const robots = isIndexable(env) ? 'index, follow, max-image-preview:large' : 'noindex, nofollow'
  const alternates = canonical ? alternateLinks(env, seo.canonical) : []
  return html`<meta name="robots" content="${robots}">
<title>${title}</title>
<meta name="description" content="${description}">
${canonical ? html`<link rel="canonical" href="${canonical}">` : ''}
${alternates.map((a) => html`<link rel="alternate" hreflang="${a.hreflang}" href="${a.href}">`)}
<meta property="og:type" content="${seo.ogType ?? 'website'}">
<meta property="og:locale" content="${OG_LOCALES[DEFAULT_PUBLIC_LANG]}">
<meta property="og:site_name" content="${s['site.name']}">
<meta property="og:title" content="${ogTitle}">
<meta property="og:description" content="${description}">
${canonical ? html`<meta property="og:url" content="${canonical}">` : ''}
${imageUrl ? html`<meta property="og:image" content="${imageUrl}">
${image.type ? html`<meta property="og:image:type" content="${image.type}">` : ''}
${image.width && image.height ? html`<meta property="og:image:width" content="${image.width}">
<meta property="og:image:height" content="${image.height}">` : ''}
${image.alt ? html`<meta property="og:image:alt" content="${image.alt}">` : ''}` : ''}
${art ? html`<meta property="article:published_time" content="${art.published}">
<meta property="article:modified_time" content="${art.modified}">
${art.section ? html`<meta property="article:section" content="${art.section}">` : ''}` : ''}
<meta name="twitter:card" content="${imageUrl ? 'summary_large_image' : 'summary'}">
<meta name="twitter:title" content="${ogTitle}">
<meta name="twitter:description" content="${description}">
${imageUrl ? html`<meta name="twitter:image" content="${imageUrl}">
${image.alt ? html`<meta name="twitter:image:alt" content="${image.alt}">` : ''}` : ''}
${renderJsonLd(seo.jsonLd)}`
}

/** <script type="application/ld+json"> — ข้อมูลล้วน (ไม่ใช่สคริปต์ที่รัน; CSP script-src 'self' ไม่บล็อก/ไม่ถูกละเมิด); ไม่มีโหนด = ไม่ใส่ */
export function renderJsonLd(nodes) {
  const list = (nodes ?? []).filter(Boolean)
  if (list.length === 0) return ''
  return raw(`<script type="application/ld+json">${jsonForScript({ '@context': 'https://schema.org', '@graph': list })}</script>`)
}

// ---------------------------------------------------------------------------------------------
// JSON-LD (schema.org) — ไม่แต่งข้อมูล: ไม่มีที่อยู่/เบอร์/sameAs/รีวิว/คะแนน/MedicalOrganization/MedicalWebPage (เหตุผลใน README + docs/PLAN.md)
// ไม่มี SITE_URL: ใส่เฉพาะโหนดที่ไม่ต้องมี URL (Organization ชื่ออย่างเดียว, Article ไม่มี url/image, FAQPage); BreadcrumbList/WebSite/CollectionPage ข้าม
// ---------------------------------------------------------------------------------------------
const compact = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== ''))

export function organizationNode(env, s) {
  const u = (p) => absUrl(env, p) ?? undefined
  const logoUrl = u(SITE_LOGO.path)
  return compact({
    '@type': 'Organization',
    '@id': u('/#organization'),
    name: oneLine(s['site.name']),
    alternateName: oneLine(s['site.name_en']) || undefined,
    url: u('/'),
    description: truncateText(s['site.description'], 300) || undefined,
    logo: logoUrl ? { '@type': 'ImageObject', url: logoUrl, width: SITE_LOGO.width, height: SITE_LOGO.height } : undefined,
  })
}

export function websiteNode(env, s) {
  const home = absUrl(env, '/')
  if (!home) return null
  return compact({
    '@type': 'WebSite',
    '@id': absUrl(env, '/#website'),
    url: home,
    name: oneLine(s['site.name']),
    alternateName: oneLine(s['site.name_en']) || undefined,
    inLanguage: DEFAULT_PUBLIC_LANG,
    publisher: { '@id': absUrl(env, '/#organization') },
  })
}

export function breadcrumbNode(env, canonicalPath, crumbs) {
  const items = crumbs.map((c, i) => {
    const item = absUrl(env, c.path)
    return item ? { '@type': 'ListItem', position: i + 1, name: oneLine(c.name), item } : null
  })
  if (items.length === 0 || items.some((i) => i === null)) return null
  return { '@type': 'BreadcrumbList', '@id': `${absUrl(env, canonicalPath)}#breadcrumb`, itemListElement: items }
}

// FAQPage: ใช้เฉพาะคู่ถาม-ตอบ "ที่แสดงบนหน้าจริง" (ผู้เรียกส่งรายการเดียวกับที่เรนเดอร์) — ข้อความล้วน
export function faqNode(env, canonicalPath, items) {
  const list = (items ?? []).filter((x) => x && x.q && x.a)
  if (list.length === 0) return null
  const url = absUrl(env, canonicalPath)
  return compact({
    '@type': 'FAQPage',
    '@id': url ? `${url}#faq` : undefined,
    url: url ?? undefined,
    inLanguage: DEFAULT_PUBLIC_LANG,
    mainEntity: list.map(({ q, a }) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })),
  })
}

const PAGE_TYPES = { home: 'WebPage', about: 'AboutPage', services: 'WebPage', articles: 'CollectionPage' }

/** กราฟ JSON-LD ของหน้าหลัก (หน้าแรก/เกี่ยวกับ/บริการ/รายการบทความ): Organization (+ WebSite เฉพาะหน้าแรก) + WebPage ตามชนิด + BreadcrumbList + FAQPage */
export function pageGraph(env, s, { kind, canonicalPath, title, description, crumbs = [], faq = [] }) {
  const nodes = [organizationNode(env, s)]
  if (kind === 'home') nodes.push(websiteNode(env, s))
  const url = absUrl(env, canonicalPath)
  const breadcrumb = crumbs.length ? breadcrumbNode(env, canonicalPath, crumbs) : null
  if (url) {
    nodes.push(compact({
      '@type': PAGE_TYPES[kind] ?? 'WebPage',
      '@id': `${url}#webpage`,
      url,
      name: oneLine(title),
      description: oneLine(description) || undefined,
      inLanguage: DEFAULT_PUBLIC_LANG,
      // หน้าอื่นนอกจากหน้าแรกไม่มีโหนด WebSite ในกราฟ: ฝังโหนดย่อที่นิยาม @id เอง (กันอ้าง @id ที่ไม่มีโหนด)
      isPartOf: kind === 'home' ? { '@id': absUrl(env, '/#website') } : { '@type': 'WebSite', '@id': absUrl(env, '/#website'), url: absUrl(env, '/'), name: oneLine(s['site.name']) },
      publisher: { '@id': absUrl(env, '/#organization') },
      breadcrumb: breadcrumb ? { '@id': breadcrumb['@id'] } : undefined,
    }))
  }
  if (breadcrumb) nodes.push(breadcrumb)
  nodes.push(faqNode(env, canonicalPath, faq))
  return nodes.filter(Boolean)
}

/**
 * กราฟ JSON-LD ของบทความ: Organization + Article + BreadcrumbList (+ FAQPage ถ้ามี FAQ ที่แสดงจริง)
 * a = { title, headline, description, canonicalPath, published, modified, authorName, authorRole, authorIsTeam, section, image: {url,width,height}|null, crumbs, faq }
 */
export function articleGraph(env, s, a) {
  const url = absUrl(env, a.canonicalPath)
  const breadcrumb = a.crumbs?.length ? breadcrumbNode(env, a.canonicalPath, a.crumbs) : null
  // ผู้เขียนเดโม = ทีมสมมติ -> Organization (ไม่ใช่คนจริง); ชื่ออื่นที่แอดมินกรอกเป็นบุคคลตามที่แอดมินระบุ (ระบบไม่รับรองตัวตน)
  const author = a.authorIsTeam
    ? { '@type': 'Organization', name: oneLine(a.authorName) }
    : compact({ '@type': 'Person', name: oneLine(a.authorName), jobTitle: oneLine(a.authorRole) || undefined })
  const modified = a.modified && a.published && a.modified < a.published ? a.published : a.modified
  const article = compact({
    '@type': 'Article',
    '@id': url ? `${url}#article` : undefined,
    headline: truncateText(a.headline ?? a.title, 110),
    description: oneLine(a.description) || undefined,
    inLanguage: DEFAULT_PUBLIC_LANG,
    datePublished: a.published || undefined,
    dateModified: modified || undefined,
    author,
    publisher: absUrl(env, '/#organization') ? { '@id': absUrl(env, '/#organization') } : undefined,
    url: url ?? undefined,
    mainEntityOfPage: url ? { '@type': 'WebPage', '@id': url } : undefined,
    image: a.image?.url ? [a.image.url] : undefined,
    articleSection: a.section || undefined,
  })
  return [organizationNode(env, s), article, breadcrumb, faqNode(env, a.canonicalPath, a.faq)].filter(Boolean)
}

// ---------------------------------------------------------------------------------------------
// robots.txt / sitemap.xml / llms.txt
// ---------------------------------------------------------------------------------------------
// ตัวเก็บข้อมูลเพื่อ "ฝึกโมเดล AI" (ลูกค้าเลือกบล็อกด้วย AI_TRAINING=block — ค่าเริ่มต้น allow ตามข้อ 11 ของแผน)
// รายชื่อเขียนจากความจำ ยังไม่ได้ตรวจกับเอกสารปัจจุบันของแต่ละผู้ให้บริการ; robots.txt เป็นข้อตกลง ไม่ใช่การบังคับ
export const AI_TRAINING_BOTS = Object.freeze(['GPTBot', 'Google-Extended', 'CCBot', 'ClaudeBot', 'anthropic-ai', 'Applebot-Extended'])

/**
 * ไม่ตั้ง SITE_INDEXABLE=1: ปิดทั้งเว็บ (Disallow: / ไม่มี Sitemap)
 * ตั้งแล้ว: อนุญาตทั้งหมด ยกเว้นหลังบ้านและ /api/ + ชี้ Sitemap (ถ้าตั้ง SITE_URL)
 * ตั้งใจ "ไม่" Disallow /img/: รูปบทความต้องให้ Googlebot-Image เก็บ/จัดทำดัชนีได้ และตัวสร้างพรีวิวลิงก์ (Facebook/X/LINE) ต้องโหลด og:image จาก /img/<id> ได้
 * (รูปที่ไม่ได้ผูกกับบทความเผยแพร่ไม่มีลิงก์จากหน้าใด และ id เป็น UUID สุ่ม; ตอนยังไม่เปิดทำดัชนีทุกคำตอบของ /img/ มี X-Robots-Tag: noindex อยู่แล้ว)
 */
export function robotsTxt(env) {
  if (!isIndexable(env)) return 'User-agent: *\nDisallow: /\n'
  const lines = ['User-agent: *', 'Allow: /', 'Disallow: /admin', 'Disallow: /api/', 'Disallow: /_admin', '']
  if (String(env?.AI_TRAINING ?? '').trim().toLowerCase() === 'block') { // ไม่สนตัวพิมพ์/ช่องว่างท้าย (พิมพ์ "Block" ใน dashboard ก็ได้ผล)
    for (const bot of AI_TRAINING_BOTS) lines.push(`User-agent: ${bot}`, 'Disallow: /', '')
  }
  const sitemap = absUrl(env, '/sitemap.xml')
  if (sitemap) lines.push(`Sitemap: ${sitemap}`, '')
  return lines.join('\n')
}

// ตัวควบคุมที่ XML 1.0 ไม่อนุญาต + & < > " '
export const xmlEscape = (v) => String(v ?? '')
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')

/**
 * sitemap.xml: หน้าสาธารณะ (/, /about, /services, /articles) + บทความที่เผยแพร่แล้ว — ไม่มีฉบับร่าง/หลังบ้าน
 * articles = ผลของ listSitemapArticles (กรองเผยแพร่แล้วที่ต้นทาง); ไม่มี SITE_URL = null (ผู้เรียกตอบ 404)
 * lastmod: เฉพาะที่ผ่านช่วงปกติ (validIso) — หน้าคงที่ไม่ใส่ (ไม่มีวันที่จริงให้ใส่; ค่าเท็จเสียหายกว่าไม่ใส่)
 */
export function sitemapXml(env, articles, now = new Date()) {
  if (!siteOrigin(env)) return null
  const entries = [{ path: '/' }, { path: '/about' }, { path: '/services' }]
  const arts = []
  let newest = ''
  for (const a of articles) {
    const loc = absUrl(env, `/articles/${a.slug}`)
    if (!loc || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(a.slug)) continue
    const lastmod = validIso(a.updated_at, now) ?? validIso(a.published_at, now)
    if (lastmod && lastmod > newest) newest = lastmod
    arts.push({ loc, lastmod })
  }
  entries.push({ path: '/articles', lastmod: newest || null })
  const urls = [
    ...entries.map((e) => ({ loc: absUrl(env, e.path), lastmod: e.lastmod ?? null })),
    ...arts,
  ]
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `<url><loc>${xmlEscape(u.loc)}</loc>${u.lastmod ? `<lastmod>${xmlEscape(u.lastmod)}</lastmod>` : ''}</url>`).join('\n')}\n</urlset>\n`
}

// Markdown: ตัวอักษรที่ทำให้ข้อความกลายเป็นลิงก์/โครงสร้างถูกหนีด้วย \ (ชื่อบทความมาจากผู้ใช้)
const mdText = (v, max) => truncateText(v, max).replace(/[\\[\]<>`*_#|]/g, '\\$&')

/**
 * llms.txt (รูปแบบของ llmstxt.org): สรุปเว็บให้ AI อ่าน — ชื่อ คำอธิบาย ข้อความแจ้งของเว็บ ลิงก์หน้าหลัก + บทความที่เผยแพร่ (ไม่มีฉบับร่าง)
 * ยังไม่ชัดว่าผู้ให้บริการรายใหญ่ใช้ไฟล์นี้จริงหรือไม่ — ต้นทุนต่ำจึงทำไว้ ไม่ขายเป็นจุดเด่น; ไม่มี SITE_URL = null (ลิงก์ต้องเป็น URL เต็ม)
 */
export function llmsTxt(env, s, articles) {
  if (!siteOrigin(env)) return null
  const name = mdText(s['site.name'], 150)
  const nameEn = oneLine(s['site.name_en'])
  const pages = [
    ['หน้าแรก', '/', s['seo.home.description']],
    ['เกี่ยวกับเรา', '/about', s['seo.about.description']],
    ['บริการ', '/services', s['seo.services.description']],
    ['บทความสุขภาพทั้งหมด', '/articles', s['seo.articles.description']],
  ]
  const lines = [
    `# ${name}${nameEn ? ` (${mdText(nameEn, 80)})` : ''}`,
    '',
    `> ${mdText(s['site.description'], 300)}`,
    '',
    `- ข้อความแจ้งบนเว็บ: ${mdText(s['banner.text'], 150)}`,
    `- ${mdText(s['footer.emergency'], 150)}`,
    '- เนื้อหาในเว็บเป็นข้อมูลสุขภาพทั่วไปเพื่อประกอบความเข้าใจ ไม่ใช่การวินิจฉัยหรือคำแนะนำเฉพาะบุคคล',
    '',
    '## หน้าหลัก',
    '',
    ...pages.map(([label, path, desc]) => `- [${mdText(label, 80)}](${absUrl(env, path)}): ${mdText(desc, 200)}`),
    '',
    '## บทความ',
    '',
    ...(articles.length
      ? articles.slice(0, 200).filter((a) => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(a.slug)).map((a) => `- [${mdText(a.title, 150)}](${absUrl(env, `/articles/${a.slug}`)})${a.summary ? `: ${mdText(a.summary, 200)}` : ''}`)
      : ['- (ยังไม่มีบทความที่เผยแพร่)']),
    '',
    '## ข้อมูลสำหรับเครื่องมือ',
    '',
    `- [Sitemap](${absUrl(env, '/sitemap.xml')})`,
    '',
  ]
  return lines.join('\n')
}
