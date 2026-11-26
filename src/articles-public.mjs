// หน้าสาธารณะของบทความ (ขั้น 8): รายการ /articles (แบ่งหน้า + กรองหมวด) และบทความ /articles/<slug>
//
// กฎความปลอดภัย/ความถูกต้อง (มีเทสต์ใน test/articles-public.test.mjs):
//  - อ่านจากฐานข้อมูลผ่านชุดฟังก์ชัน "published" ของ src/db.mjs เท่านั้น (listPublishedArticles / countPublishedArticles / getPublishedArticle /
//    listRelatedArticles / findRedirectSlug) — ห้ามนำฟังก์ชันอ่านของหลังบ้าน (ที่เห็นฉบับร่างด้วย) มาใช้ในไฟล์นี้ (เทสต์สแกนไฟล์สาธารณะ)
//    ฉบับร่าง / ยังไม่ถึงวันเผยแพร่ / slug ไม่มีหรือสงวน / slug รูปแบบผิด -> คืน null (index.mjs ตอบ 404 หน้าเดียวกันทุกกรณี ไม่บอกว่าเป็นร่างหรือไม่พบ)
//  - ?cat= ตรวจกับ categoryKeys() เท่านั้น (ไม่ตรง = ไม่กรอง) ค่าดิบจาก URL ไม่ถูกสะท้อนลงหน้า/canonical/JSON-LD; ?page= ตรวจรูปแบบแล้ว clampInt
//  - body_html จากฐานข้อมูลไม่ถูกเชื่อตรง ๆ: ใช้เมื่อ render_version == RENDER_VERSION "และ" ผ่านตัวตรวจโครงสร้าง (allowlist แท็ก/แอตทริบิวต์/ลิงก์) ไม่งั้นแปลงใหม่จาก body_markdown
//  - FAQ/แหล่งอ้างอิง (JSON ในคอลัมน์) parse ด้วย try/catch ตรวจรูปร่างทุกสมาชิก; URL อ้างอิงผ่าน checkUrl (http/https เท่านั้น) ก่อนแสดงและก่อนใส่ rel
//  - ค่าทุกตัวแสดงผ่าน html`` (escape) ยกเว้น HTML ที่ผ่านตัวตรวจข้างบนซึ่งใส่ผ่าน raw() ที่เดียว
import { html, raw } from './html.mjs'
import { ensureSeeded, getSettings, countPublishedArticles, listPublishedArticles, getPublishedArticle, listRelatedArticles, findRedirectSlug, clampInt } from './db.mjs'
import { CATEGORIES, categoryKeys, categoryLabel } from './categories.mjs'
import { IMAGE_ID_RE } from './images.mjs'
import { LINK_REL, RENDER_VERSION, checkUrl, excerptText, renderMarkdown } from './markdown.mjs'
import { SAMPLE_AUTHOR } from './seed.mjs'
import { SLUG_RE, isReservedSlug } from './articles.mjs'
import { CONTROL_SINGLE } from './textrules.mjs'
import { articleCard, decor, faqItems } from './components.mjs'
import { DEFAULT_OG_IMAGE, absUrl, articleGraph, bangkokDay, oneLine, pageGraph, thaiDate, truncateText, validIso } from './seo.mjs'

export const PAGE_SIZE = 9
export const ARTICLE_CSS = '/css/articles.css'
export const TOC_MIN_HEADINGS = 3
export const TOC_MIN_CHARS = 1500
export const MAX_FAQ = 5
export const MAX_REFERENCES = 20
// ความเร็วอ่านภาษาไทยที่ใช้ประมาณ "เวลาอ่าน" (ตัวอักษรที่ไม่ใช่ช่องว่างต่อนาที) — ค่าประมาณเอง ไม่ใช่ตัวเลขจากงานวิจัย
export const READ_CHARS_PER_MIN = 800

// ---------------------------------------------------------------------------------------------
// เนื้อหา: ตรวจ body_html ที่เก็บไว้ / แปลงใหม่ / สารบัญ / เวลาอ่าน
// ---------------------------------------------------------------------------------------------
const ALLOWED_TAGS = new Set(['a', 'p', 'h2', 'h3', 'strong', 'em', 'ul', 'ol', 'li', 'blockquote', 'hr', 'code', 'br'])
const TAG_RE = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)([^<>]*)>/g
const decodeEntities = (t) => t.replace(/&(?:amp|lt|gt|quot|#39|#96);/g, (m) => ({ '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&#96;': '`' })[m])

/**
 * ตัวตรวจโครงสร้าง HTML ของตัวแปลง Markdown (เวลาเชิงเส้น): ทุก "<" ต้องเป็นแท็กใน allowlist, แท็กอื่นไม่มีแอตทริบิวต์,
 * <a> มีเฉพาะ href (ผ่าน checkUrl) + rel ที่ตรงสตริงตรึงไว้ (ลิงก์ภายนอก) — ผ่าน = ปลอดภัยพอจะใส่ผ่าน raw()
 * ไม่ตรวจความสมดุลของแท็ก (เบราว์เซอร์จัดการเอง ไม่เป็นช่องโหว่ XSS) — ตรวจเฉพาะ "สิ่งที่รันได้/หลุดจากกรอบ"
 */
export function isSafeBodyHtml(h) {
  if (typeof h !== 'string') return false
  let tagCount = 0
  let match
  TAG_RE.lastIndex = 0
  while ((match = TAG_RE.exec(h))) {
    tagCount++
    const [, closing, name, attrs] = match
    if (!ALLOWED_TAGS.has(name)) return false
    if (closing || name !== 'a') { if (attrs !== '') return false; continue } // แท็กปิดและแท็กอื่นนอกจาก <a> เปิดต้องไม่มีแอตทริบิวต์
    const m = /^ href="([^"<>]*)"(?: rel="([^"<>]*)")?$/.exec(attrs)
    if (!m) return false
    const url = checkUrl(decodeEntities(m[1]))
    if (!url) return false
    if (url.external ? m[2] !== LINK_REL : m[2] !== undefined) return false
  }
  return (h.match(/</g) ?? []).length === tagCount // "<" ที่ไม่ได้เป็นแท็ก = ผิดปกติ (ผลของตัวแปลงต้อง escape เป็น &lt; หมด)
}

/** HTML ของเนื้อหาที่ปลอดภัยจะใส่หน้าได้: ใช้ของที่เก็บไว้ถ้าเวอร์ชันตรง+ผ่านตัวตรวจ ไม่งั้นแปลงใหม่จาก body_markdown (ไม่ throw: ผิดพลาด = '') */
export function safeBodyHtml(a) {
  if (a.render_version === RENDER_VERSION && typeof a.body_html === 'string' && a.body_html !== '' && isSafeBodyHtml(a.body_html)) return a.body_html
  try {
    const r = renderMarkdown(typeof a.body_markdown === 'string' ? a.body_markdown : '')
    return r.error ? '' : r.html
  } catch {
    return ''
  }
}

const plainText = (h) => decodeEntities(h.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim()

/** ใส่ id ให้ h2/h3 ที่ตัวแปลงสร้าง (sec-1, sec-2, ...) + สร้างรายการสารบัญ; h3 ที่มาก่อน h2 แรกถูกยกเป็น h2 (ไม่ให้ลำดับหัวข้อข้ามระดับจาก h1) */
export function addHeadingIds(h) {
  const toc = []
  let seenH2 = false
  const out = h.replace(/<h([23])>([\s\S]*?)<\/h\1>/g, (_m, lvl, inner) => {
    const level = lvl === '2' || !seenH2 ? 2 : 3
    if (level === 2) seenH2 = true
    const id = `sec-${toc.length + 1}`
    if (toc.length < 60) toc.push({ id, level, text: plainText(inner) })
    return `<h${level} id="${id}">${inner}</h${level}>`
  })
  return { html: out, toc }
}

export function readingMinutes(text) {
  const chars = String(text ?? '').replace(/\s+/g, '').length
  return Math.max(1, Math.ceil(chars / READ_CHARS_PER_MIN))
}

// ---------------------------------------------------------------------------------------------
// FAQ / แหล่งอ้างอิง ต่อบทความ (JSON ในฐานข้อมูล — ไม่เชื่อรูปร่าง)
// ---------------------------------------------------------------------------------------------
const CONTROL_G = new RegExp(CONTROL_SINGLE.source, 'g')
const cleanText = (v, max) => {
  if (typeof v !== 'string') return ''
  const t = v.replace(CONTROL_G, ' ').replace(/\s+/g, ' ').trim()
  return t.length > max ? '' : t
}
const parseJsonArray = (raw) => {
  if (typeof raw !== 'string') return []
  try {
    const v = JSON.parse(raw)
    return Array.isArray(v) ? v : []
  } catch {
    return []
  }
}

/** FAQ: [{q, a}] ตรวจรูปร่างทุกสมาชิก (ไม่ใช่ออบเจ็กต์/ฟิลด์ไม่ใช่ข้อความ/ว่าง/ยาวเกิน = ข้ามสมาชิกนั้น) สูงสุด MAX_FAQ */
export function parseFaq(raw) {
  const out = []
  for (const it of parseJsonArray(raw).slice(0, 50)) {
    if (!it || typeof it !== 'object' || Array.isArray(it)) continue
    const q = cleanText(it.q, 300)
    const a = cleanText(it.a, 1500)
    if (q && a) out.push({ q, a })
    if (out.length >= MAX_FAQ) break
  }
  return out
}

/** แหล่งอ้างอิง: [{title, url}] — url ต้องผ่าน checkUrl และเป็น http(s) ภายนอกเท่านั้น (ไม่รับ mailto/พาธภายใน) ชื่อว่าง = ใช้ URL เป็นชื่อ */
export function parseReferences(raw) {
  const out = []
  for (const it of parseJsonArray(raw).slice(0, 100)) {
    if (!it || typeof it !== 'object' || Array.isArray(it) || typeof it.url !== 'string') continue
    const ok = checkUrl(it.url)
    if (!ok || !ok.external || !/^https?:\/\//i.test(ok.url)) continue
    out.push({ title: cleanText(it.title, 200) || ok.url, url: ok.url })
    if (out.length >= MAX_REFERENCES) break
  }
  return out
}

// ---------------------------------------------------------------------------------------------
// รูปแชร์ (og:image): og_image_id ?? cover_image_id (ต้องรูปแบบ id ถูกและมีรูปจริงในตาราง images) ไม่งั้นภาพเริ่มต้นของเว็บ
// ใช้เฉพาะคอลัมน์ของ "บทความนี้" — รูปปกของฉบับร่างไม่มีทางเข้ามา (ฉบับร่างไม่ถูกอ่านเลย)
// ---------------------------------------------------------------------------------------------
const posInt = (n) => (Number.isInteger(n) && n > 0 ? n : undefined)
export function articleImage(a) {
  if (typeof a.og_image_id === 'string' && IMAGE_ID_RE.test(a.og_image_id) && a.og_ok_id === a.og_image_id) {
    return { path: `/img/${a.og_image_id}`, width: posInt(a.og_width), height: posInt(a.og_height), alt: oneLine(a.og_alt) || a.title, type: 'image/webp' }
  }
  if (typeof a.cover_image_id === 'string' && IMAGE_ID_RE.test(a.cover_image_id) && typeof a.cover_alt === 'string') {
    return { path: `/img/${a.cover_image_id}`, width: posInt(a.cover_width), height: posInt(a.cover_height), alt: oneLine(a.cover_alt) || a.title, type: 'image/webp' }
  }
  return DEFAULT_OG_IMAGE
}

// ---------------------------------------------------------------------------------------------
// หน้ารายการ /articles
// ---------------------------------------------------------------------------------------------
const listHref = (category, page) => {
  const q = []
  if (category) q.push(`cat=${category}`) // category ผ่าน categoryKeys() แล้ว (a-z และขีดเท่านั้น)
  if (page > 1) q.push(`page=${page}`)
  return `/articles${q.length ? `?${q.join('&')}` : ''}`
}

/** คืน { s, opts } (200) | { redirect } (301 — ?page= เกินหน้าสุดท้ายที่มี) | null (404 — ?page= ไม่ใช่เลขจำนวนเต็มบวกรูปแบบปกติ) — searchParams จาก URL ของคำขอ */
export async function articlesIndexView(env, searchParams, { now = new Date() } = {}) {
  await ensureSeeded(env.DB, env)
  const catRaw = searchParams.get('cat')
  const category = typeof catRaw === 'string' && categoryKeys().includes(catRaw) ? catRaw : null
  // ?page= ที่ส่งมา ต้องเป็นเลขจำนวนเต็มบวกไม่ขึ้นต้นด้วย 0 ≤ 6 หลัก (ไม่งั้น 404 — ไม่ตกกลับเป็นหน้า 1 เงียบ ๆ ให้เกิดหน้าซ้ำ)
  const pageRaw = searchParams.get('page')
  if (pageRaw !== null && !/^[1-9]\d{0,5}$/.test(pageRaw)) return null
  const requested = pageRaw === null ? 1 : Number(pageRaw)
  const [s, total] = await Promise.all([getSettings(env.DB), countPublishedArticles(env.DB, { category, now })])
  const lastPage = Math.max(1, Math.ceil(total / PAGE_SIZE))
  if (requested > lastPage) return { redirect: listHref(category, lastPage) } // เกินช่วง -> 301 ไปหน้าสุดท้ายที่มี
  const page = clampInt(requested, 1, lastPage, 1)
  const items = total ? await listPublishedArticles(env.DB, { category, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE, now }) : []

  const catLabel = category ? categoryLabel(category) : null
  const heading = s['articles.hero.title']
  const h1 = catLabel ? `${heading} · ${catLabel}` : heading
  // รูปแบบ title เดียวกันทุกหน้า: "<ส่วนหัวของ seo.articles.title>[ · หมวด][ · หน้า N เมื่อ N > 1] | <ส่วนท้าย>" (หน้า 1 ไม่มีตัวเลขหน้า)
  const isDefault = !category && page === 1
  const [titleHead, titleTail] = (() => {
    const t = String(s['seo.articles.title'])
    const i = t.lastIndexOf(' | ')
    return i > 0 ? [t.slice(0, i), t.slice(i + 3)] : [t, '']
  })()
  const title = `${titleHead}${catLabel ? ` · ${catLabel}` : ''}${page > 1 ? ` · หน้า ${page}` : ''}${titleTail ? ` | ${titleTail}` : ''}`
  const description = truncateText(isDefault ? s['seo.articles.description'] : `${catLabel ? `บทความหมวด${catLabel}: ` : ''}${page > 1 ? `หน้า ${page}: ` : ''}${s['seo.articles.description']}`, 155)
  // canonical: กรองหมวด -> ชี้ /articles (กันหน้าซ้ำ); แบ่งหน้า -> ชี้ตัวเอง (ข้อ 8.1)
  const canonical = !category && page > 1 ? `/articles?page=${page}` : '/articles'

  const chips = html`<nav class="reveal" aria-label="หมวดบทความ"><ul class="chip-list" role="list">
<li><a class="chip chip-outline" href="/articles"${!category ? raw(' aria-current="true"') : ''}>ทั้งหมด</a></li>
${CATEGORIES.map((c) => html`<li><a class="chip chip-outline" href="/articles?cat=${c.key}"${c.key === category ? raw(' aria-current="true"') : ''}>${c.label}</a></li>`)}
</ul></nav>`

  const pager = lastPage > 1 ? html`<nav class="pager" aria-label="แบ่งหน้า">
${page > 1 ? html`<a class="btn btn-secondary btn-sm" href="${listHref(category, page - 1)}" rel="prev">ก่อนหน้า</a>` : html`<span class="pager-gap" aria-hidden="true"></span>`}
<p class="pager-info muted">หน้า ${page} จาก ${lastPage}</p>
${page < lastPage ? html`<a class="btn btn-secondary btn-sm" href="${listHref(category, page + 1)}" rel="next">ถัดไป</a>` : html`<span class="pager-gap" aria-hidden="true"></span>`}
</nav>` : ''

  const body = html`
<section class="page-head has-deco" aria-labelledby="articles-title">
${decor('a')}
<div class="container">
<h1 id="articles-title" class="enter-soft">${h1}</h1>
<p class="lead enter-soft d1">${s['articles.hero.subtitle']}</p>
</div>
</section>

<section class="section" aria-label="รายการบทความ">
<div class="container">
<div class="filter-bar">${chips}</div>
${items.length
    ? html`<div class="card-grid article-grid">
${items.map((a, i) => articleCard(a, { level: 2, index: i }))}
</div>`
    : html`<div class="notice reveal" role="status"><p>${s['articles.empty']}</p></div>`}
${pager}
</div>
</section>`

  const crumbs = [{ name: 'หน้าแรก', path: '/' }, { name: heading, path: '/articles' }]
  return {
    s,
    opts: {
      title, description, path: '/articles', body, extraCss: [ARTICLE_CSS],
      seo: { canonical, jsonLd: pageGraph(env, s, { kind: 'articles', canonicalPath: canonical, title: h1, description, crumbs }) },
    },
  }
}

// ---------------------------------------------------------------------------------------------
// หน้าบทความ /articles/<slug>
// ---------------------------------------------------------------------------------------------
/**
 * คืน { s, opts } (200) | { redirect: '/articles/<slug ใหม่>' } (301 — slug เก่าของบทความที่เผยแพร่อยู่) | null (404)
 * slug ต้องรูปแบบถูก (SLUG_RE ≤ 100) และไม่สงวน มิฉะนั้น null โดยไม่แตะฐานข้อมูล
 */
export const validSlug = (slug) => typeof slug === 'string' && slug.length <= 100 && SLUG_RE.test(slug) && !isReservedSlug(slug)

/** slug -> พาธปลายทางจริง (บทความเผยแพร่อยู่ = พาธของมันเอง; slug เก่า = พาธ slug ปัจจุบัน) | null — ไว้ทำ 301 ฮอปเดียว (ตัด "/" ท้าย, ตัวใหญ่->ตัวเล็ก) */
export async function resolveArticleSlug(env, slug, { now = new Date() } = {}) {
  if (!validSlug(slug)) return null
  await ensureSeeded(env.DB, env)
  if (await getPublishedArticle(env.DB, slug, 'th', { now })) return `/articles/${slug}`
  const target = await findRedirectSlug(env.DB, slug, 'th', { now })
  return validSlug(target) ? `/articles/${target}` : null
}

export async function articleView(env, slug, { now = new Date() } = {}) {
  if (!validSlug(slug)) return null
  await ensureSeeded(env.DB, env)
  const a = await getPublishedArticle(env.DB, slug, 'th', { now })
  if (!a) {
    const target = await findRedirectSlug(env.DB, slug, 'th', { now })
    return validSlug(target) ? { redirect: `/articles/${target}` } : null
  }
  const [s, related] = await Promise.all([
    getSettings(env.DB),
    listRelatedArticles(env.DB, { category: a.category, excludeId: a.id, limit: 3, now }),
  ])

  const { html: bodyHtml, toc } = addHeadingIds(safeBodyHtml(a))
  const text = plainText(bodyHtml)
  const faq = parseFaq(a.faq_json)
  const refs = parseReferences(a.references_json)
  const cat = categoryLabel(a.category)
  const canonical = `/articles/${a.slug}`
  const published = validIso(a.published_at, now)
  const modifiedRaw = validIso(a.updated_at, now)
  const modified = modifiedRaw && published && modifiedRaw < published ? published : modifiedRaw
  const showModified = modified && published && bangkokDay(modified) !== bangkokDay(published)
  const image = articleImage(a)
  const showToc = toc.length >= TOC_MIN_HEADINGS && text.length >= TOC_MIN_CHARS

  const summary = oneLine(a.summary)
  let excerpt = ''
  if (!a.seo_description && !summary) {
    try { excerpt = excerptText(a.body_markdown, 155) } catch { excerpt = '' }
  }
  const description = truncateText(oneLine(a.seo_description) || summary || excerpt || s['site.description'], 155)
  // title ทั้งก้อน (รวม " | ชื่อเว็บ") ไม่เกิน ~60 ตัวอักษร: เหลืองบประมาณให้ชื่อบทความหลังหักส่วนต่อท้าย (อย่างน้อย 20)
  const tail = ` | ${s['site.name']}`
  const title = `${truncateText(oneLine(a.seo_title) || a.title, Math.max(20, 60 - [...tail].length))}${tail}`

  const cover = typeof a.cover_image_id === 'string' && IMAGE_ID_RE.test(a.cover_image_id) && typeof a.cover_alt === 'string' && posInt(a.cover_width) && posInt(a.cover_height)
    ? html`<figure class="article-cover"><img src="/img/${a.cover_image_id}" width="${a.cover_width}" height="${a.cover_height}" alt="${a.cover_alt}" fetchpriority="high" decoding="async"></figure>`
    : ''

  const body = html`
<section class="page-head article-head has-deco" aria-labelledby="art-title">
${decor('a')}
<div class="container article-wrap">
<nav class="breadcrumb" aria-label="เส้นทางหน้า">
<ol>
<li><a href="/">หน้าแรก</a></li>
<li><a href="/articles">บทความ</a></li>
<li><span aria-current="page">${a.title}</span></li>
</ol>
</nav>
${cat ? html`<p class="art-cat"><a class="chip chip-outline" href="/articles?cat=${a.category}">${cat}</a></p>` : ''}
<h1 id="art-title" class="enter-soft">${a.title}</h1>
${summary ? html`<p class="lead enter-soft d1">${summary}</p>` : ''}
<dl class="byline enter-soft d2">
<div><dt>ผู้เขียน</dt><dd>${a.author_name}${a.author_role ? html` · ${a.author_role}` : ''}</dd></div>
${a.reviewer_name ? html`<div><dt>ผู้ตรวจทาน</dt><dd>${a.reviewer_name}</dd></div>` : ''}
${published ? html`<div><dt>เผยแพร่</dt><dd><time datetime="${published}">${thaiDate(published)}</time></dd></div>` : ''}
${showModified ? html`<div><dt>ปรับปรุงล่าสุด</dt><dd><time datetime="${modified}">${thaiDate(modified)}</time></dd></div>` : ''}
<div><dt>เวลาอ่าน</dt><dd>ประมาณ ${readingMinutes(text)} นาที</dd></div>
</dl>
</div>
</section>

<section class="section article-section">
<div class="container article-wrap">
${cover}
<div class="article-layout${showToc ? ' has-toc' : ''}">
${showToc ? html`<nav class="toc-box" aria-label="สารบัญ"><details class="toc" open>
<summary>สารบัญ</summary>
<ol>
${toc.map((t) => html`<li class="toc-l${t.level}"><a href="#${t.id}">${t.text}</a></li>`)}
</ol>
</details></nav>` : ''}
<div class="article-main">
<div class="prose">${raw(bodyHtml)}</div>
<p class="article-note"><small>ข้อมูลในบทความนี้เป็นความรู้ทั่วไป ไม่ใช่การวินิจฉัยหรือคำแนะนำเฉพาะบุคคล</small></p>
${faq.length ? html`<section class="article-block" aria-labelledby="art-faq-title">
<h2 id="art-faq-title">คำถามที่พบบ่อยจากบทความนี้</h2>
${faqItems(faq)}
</section>` : ''}
${refs.length ? html`<section class="article-block" aria-labelledby="art-refs-title">
<h2 id="art-refs-title">แหล่งอ้างอิง</h2>
<ol class="refs">
${refs.map((r) => html`<li><a href="${r.url}" rel="${LINK_REL}">${r.title}</a></li>`)}
</ol>
</section>` : ''}
<p class="article-back"><a class="btn btn-secondary" href="/articles">กลับไปหน้ารายการบทความ</a></p>
</div>
</div>
</div>
</section>
${related.length ? html`
<section class="section section-mint has-deco" aria-labelledby="related-title">
${decor('c')}
<div class="container">
<div class="section-head"><h2 id="related-title" class="reveal">บทความที่เกี่ยวข้อง</h2></div>
<div class="card-grid article-grid">
${related.map((r, i) => articleCard(r, { level: 3, index: i }))}
</div>
</div>
</section>` : ''}`

  const imageUrl = absUrl(env, image.path)
  return {
    s,
    opts: {
      title, description, path: canonical, body, extraCss: [ARTICLE_CSS],
      seo: {
        canonical, ogType: 'article', ogTitle: truncateText(oneLine(a.seo_title) || a.title, 100), ogImage: image,
        article: published ? { published, modified: modified ?? published, section: cat ?? '' } : undefined,
        jsonLd: articleGraph(env, s, {
          title: a.title, headline: oneLine(a.seo_title) || a.title, description, canonicalPath: canonical, published, modified,
          authorName: a.author_name, authorRole: a.author_role, authorIsTeam: a.author_name === SAMPLE_AUTHOR, section: cat ?? undefined,
          image: imageUrl ? { url: imageUrl } : null,
          crumbs: [{ name: 'หน้าแรก', path: '/' }, { name: s['articles.hero.title'], path: '/articles' }, { name: a.title, path: canonical }],
          faq,
        }),
      },
    },
  }
}
