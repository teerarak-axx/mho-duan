// บทความ (ขั้น 7): ตรวจฟอร์ม + ชั้นเข้าถึง D1 ของตาราง articles สำหรับหลังบ้าน
// เนื้อหา Markdown แปลงด้วย renderMarkdown ของ src/markdown.mjs เท่านั้น (ตอนบันทึก) เก็บ body_html + render_version; ห้ามเก็บ HTML ดิบจากผู้ใช้
// ทุกคิวรีผูกค่าด้วย bind; ค่าที่ผู้ใช้ใส่แสดงผ่าน html`` เท่านั้น (ดู src/admin-articles.mjs)
import { MAX_LENGTH, RENDER_VERSION, renderMarkdown } from './markdown.mjs'
import { categoryKeys } from './categories.mjs'
import { DEFAULT_LANG, SAMPLE_AUTHOR } from './seed.mjs'
import { IMAGE_ID_RE } from './images.mjs'
import { CONTROL_MESSAGE, CONTROL_MULTILINE, CONTROL_SINGLE } from './textrules.mjs'

export const LIMITS = Object.freeze({ title: 120, summary: 300, seoTitle: 60, seoDescription: 160, author: 80, role: 80, slug: 100 })
export const DEFAULT_AUTHOR_ROLE = 'ทีมเนื้อหา (ตัวอย่าง)'
// ผู้ตรวจทาน = ค่าล็อก (ไม่มีชื่อแพทย์ปลอม — CLAUDE.md): แอดมินแก้ไม่ได้
export const LOCKED_REVIEWER = Object.freeze({ name: SAMPLE_AUTHOR, role: 'ผู้ตรวจทาน (ตัวอย่าง)' })
export const articleLimits = (env) => ({ count: env?.DEMO_MODE === '1' ? 20 : 500 })

export const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/

// slug สงวน (ขั้น 8): ชนกับเส้นทางย่อย/ชื่อพิเศษใต้ /articles/ หรือของเว็บ — ห้ามบันทึกที่ฟอร์มแอดมิน และหน้าสาธารณะไม่จับเส้นทางด้วย slug เหล่านี้ (404)
// + slug ที่เป็นตัวเลขล้วน (กันสับสนกับเลขหน้า/id) — ใช้ตัวเดียวกันทั้งสองฝั่ง (isReservedSlug)
export const RESERVED_SLUGS = Object.freeze(new Set([
  'new', 'edit', 'delete', 'preview', 'draft', 'drafts', 'admin', 'api', 'img', 'page', 'pages', 'feed', 'rss', 'atom', 'category', 'categories',
  'tag', 'tags', 'search', 'sitemap', 'robots', 'llms', 'index', 'articles', 'en', 'th', 'login', 'logout', 'healthz', 'favicon',
]))
export const isReservedSlug = (slug) => typeof slug === 'string' && (RESERVED_SLUGS.has(slug) || /^[0-9]+$/.test(slug))

// slug จากหัวข้อ: เก็บเฉพาะคำภาษาอังกฤษ/ตัวเลขในหัวข้อ (ภาษาไทยทำเป็น slug ASCII ตรง ๆ ไม่ได้ — สคีมา/URL รับเฉพาะ a-z 0-9 -)
// ถ้าเหลือน้อยกว่า 1 คำ ใช้ article-<สุ่ม 6 ตัว> (แก้เองได้ในฟอร์ม)
export function makeSlug(title) {
  const words = String(title ?? '').normalize('NFKD').toLowerCase().match(/[a-z0-9]+/g) ?? []
  const slug = words.join('-').slice(0, 60).replace(/-+$/, '')
  if (slug) return isReservedSlug(slug) ? `${slug}-post` : slug
  const rand = crypto.getRandomValues(new Uint32Array(1))[0].toString(36).padStart(6, '0').slice(-6)
  return `article-${rand}`
}

const single = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '')

/**
 * ตรวจฟอร์มบทความ — คืน { values, errors, rendered }
 *  values: ค่าที่ทำความสะอาดแล้ว (ใช้เติมฟอร์มกลับ) · errors: { ชื่อฟิลด์: ข้อความ } · rendered: { html } จากตัวแปลงเมื่อเนื้อหาถูกต้อง
 *  mode: 'draft' | 'publish' | 'preview' — เผยแพร่ต้องมีเนื้อหา/คำโปรยครบ; ร่าง/พรีวิวไม่บังคับ
 *  imageExists(id) -> Promise<boolean> ตรวจว่ารูปที่เลือกมีอยู่จริง (รูปที่ถูกลบไปแล้วถือว่าไม่มี)
 */
export const MIN_PUBLISHED_DATE = '2000-01-01'
// วันสูงสุด = วันนี้ + 1 ปี (เผื่อกำหนดวันล่วงหน้า) — เทียบเป็นสตริง YYYY-MM-DD ได้เพราะรูปแบบคงที่
export function maxPublishedDate(now = new Date()) {
  const d = new Date(now)
  d.setUTCFullYear(d.getUTCFullYear() + 1)
  return d.toISOString().slice(0, 10)
}

export async function validateArticle(form, { mode, imageExists, now = new Date() }) {
  const errors = {}
  const get = (k) => form.get(k)
  const values = {
    title: single(get('title')),
    slug: single(get('slug')).toLowerCase(),
    summary: typeof get('summary') === 'string' ? get('summary').replace(/\s+/g, ' ').trim() : '',
    category: single(get('category')),
    body_markdown: typeof get('body_markdown') === 'string' ? get('body_markdown').replace(/\r\n?/g, '\n') : '',
    cover_image_id: single(get('cover_image_id')),
    og_image_id: single(get('og_image_id')),
    seo_title: single(get('seo_title')),
    seo_description: single(get('seo_description')),
    author_name: single(get('author_name')),
    author_role: single(get('author_role')),
    published_date: single(get('published_date')),
  }
  for (const k of ['title', 'slug', 'summary', 'seo_title', 'seo_description', 'author_name', 'author_role']) {
    if (CONTROL_SINGLE.test(String(get(k) ?? '').replace(/[\r\n\t]/g, ' '))) errors[k] = CONTROL_MESSAGE
  }
  if (CONTROL_MULTILINE.test(values.body_markdown)) errors.body_markdown = CONTROL_MESSAGE

  if (values.title === '') errors.title ??= 'กรุณาใส่ชื่อบทความ'
  else if (values.title.length > LIMITS.title) errors.title ??= `ชื่อบทความยาวเกินกำหนด (สูงสุด ${LIMITS.title} ตัวอักษร)`

  if (values.slug === '' && !errors.title && values.title !== '') values.slug = makeSlug(values.title)
  // slug ว่าง: ชื่อถูกต้อง = สร้างจากชื่อข้างบนแล้ว; ชื่อว่าง/ผิด = แจ้งที่ชื่ออย่างเดียว (ไม่แจ้ง slug ซ้ำซ้อน)
  if (values.slug !== '' && (values.slug.length > LIMITS.slug || !SLUG_RE.test(values.slug))) errors.slug ??= 'slug ใช้ได้เฉพาะตัวอักษรอังกฤษพิมพ์เล็ก ตัวเลข และขีด (-) คั่นกลาง ยาวไม่เกิน 100 ตัวอักษร เช่น headache-notes'
  else if (isReservedSlug(values.slug)) errors.slug ??= 'slug นี้สงวนไว้ให้ระบบ (เช่น new, edit, page, feed, category หรือตัวเลขล้วน) กรุณาใช้คำอื่น'

  if (values.summary.length > LIMITS.summary) errors.summary ??= `คำโปรยยาวเกินกำหนด (สูงสุด ${LIMITS.summary} ตัวอักษร)`
  if (!categoryKeys().includes(values.category)) errors.category = 'กรุณาเลือกหมวด'
  if (values.seo_title.length > LIMITS.seoTitle) errors.seo_title ??= `ยาวเกินกำหนด (สูงสุด ${LIMITS.seoTitle} ตัวอักษร)`
  if (values.seo_description.length > LIMITS.seoDescription) errors.seo_description ??= `ยาวเกินกำหนด (สูงสุด ${LIMITS.seoDescription} ตัวอักษร)`
  if (values.author_name.length > LIMITS.author) errors.author_name ??= `ยาวเกินกำหนด (สูงสุด ${LIMITS.author} ตัวอักษร)`
  if (values.author_role.length > LIMITS.role) errors.author_role ??= `ยาวเกินกำหนด (สูงสุด ${LIMITS.role} ตัวอักษร)`

  // วันที่เผยแพร่: ว่างได้ (ระบบใช้วันที่ตอนเผยแพร่ครั้งแรก); ถ้าใส่ต้องเป็นวันที่จริงรูป YYYY-MM-DD
  if (values.published_date !== '') {
    const d = new Date(`${values.published_date}T00:00:00Z`)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(values.published_date) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== values.published_date) errors.published_date = 'วันที่ไม่ถูกต้อง (รูปแบบ ปี-เดือน-วัน เช่น 2026-11-18)'
    else if (values.published_date < MIN_PUBLISHED_DATE || values.published_date > maxPublishedDate(now)) errors.published_date = `วันที่ต้องอยู่ระหว่าง ${MIN_PUBLISHED_DATE} ถึง ${maxPublishedDate(now)}`
  }

  // รูป: ต้องเป็น id รูปแบบถูกต้องและมีอยู่จริง (รูปที่ถูกลบไปแล้วเลือกไม่ได้)
  for (const k of ['cover_image_id', 'og_image_id']) {
    if (values[k] === '') continue
    if (!IMAGE_ID_RE.test(values[k]) || !(await imageExists(values[k]))) errors[k] = 'ไม่พบรูปนี้ (อาจถูกลบไปแล้ว) กรุณาเลือกใหม่'
  }

  // เนื้อหา: ใช้ตัวแปลงเดิมเท่านั้น (เพดาน MAX_LENGTH ตรวจในตัวแปลง); ผลลัพธ์ที่ได้เป็น HTML ที่ escape/allowlist แล้ว
  let rendered = null
  if (!errors.body_markdown) {
    if (values.body_markdown.length > MAX_LENGTH) errors.body_markdown = `เนื้อหายาวเกินกำหนด (สูงสุด ${MAX_LENGTH} ตัวอักษร ตอนนี้ ${values.body_markdown.length})`
    else {
      const r = renderMarkdown(values.body_markdown)
      if (r.error) errors.body_markdown = r.error
      else rendered = { html: r.html }
    }
  }
  if (mode === 'publish') {
    if (values.summary === '') errors.summary ??= 'กรุณาใส่คำโปรยก่อนเผยแพร่'
    if (values.body_markdown.trim() === '') errors.body_markdown ??= 'กรุณาเขียนเนื้อหาก่อนเผยแพร่'
    if (values.cover_image_id === '') { /* รูปปกไม่บังคับ */ }
  }
  return { values, errors, rendered }
}

// ---------------------------------------------------------------------------------------------
// D1
// ---------------------------------------------------------------------------------------------
const LIST_COLUMNS = 'id, slug, title, category, status, published_at, updated_at'

export const ADMIN_PAGE_SIZE = 50

// แบ่งหน้า: เรียงล่าสุดก่อน (updated_at) ทั้งร่างและเผยแพร่รวมกัน — limit/offset ถูกบีบช่วงเสมอ
export async function listAdminArticles(db, { page = 1, pageSize = ADMIN_PAGE_SIZE } = {}) {
  const p = Number.isInteger(page) && page >= 1 && page <= 10000 ? page : 1
  const { results } = await db.prepare(`SELECT ${LIST_COLUMNS} FROM articles WHERE lang = ? ORDER BY updated_at DESC, id DESC LIMIT ? OFFSET ?`).bind(DEFAULT_LANG, pageSize, (p - 1) * pageSize).all()
  return results
}

export async function countAdminArticles(db) {
  const row = await db.prepare("SELECT COUNT(*) AS total, COALESCE(SUM(status = 'published'), 0) AS published FROM articles WHERE lang = ?").bind(DEFAULT_LANG).first()
  return { total: row?.total ?? 0, published: row?.published ?? 0, drafts: (row?.total ?? 0) - (row?.published ?? 0) }
}

export async function getArticle(db, id) {
  if (!Number.isInteger(id) || id < 1) return null
  return db.prepare('SELECT * FROM articles WHERE lang = ? AND id = ?').bind(DEFAULT_LANG, id).first()
}

export async function imageExistsIn(db, id) {
  return (await db.prepare('SELECT 1 AS ok FROM images WHERE id = ?').bind(id).first()) !== null
}

export async function slugTaken(db, slug, exceptId = 0) {
  return (await db.prepare('SELECT 1 AS ok FROM articles WHERE lang = ? AND slug = ? AND id <> ?').bind(DEFAULT_LANG, slug, exceptId).first()) !== null
}

// จำแนกข้อผิดพลาดของ D1/SQLite ให้เฉพาะเจาะจง (ไม่เหมารวมทุก constraint เป็น "slug ซ้ำ"):
//  - UNIQUE ของ (lang, slug) = slug ซ้ำ · FOREIGN KEY = รูปที่อ้างถึงไม่มีแล้ว · อย่างอื่น (CHECK ฯลฯ) = บั๊ก ให้โยนต่อ (500 ไม่รั่วรายละเอียด)
export function classifyDbError(err) {
  const m = String(err?.message ?? err)
  if (/UNIQUE constraint failed: articles\.lang, articles\.slug/i.test(m)) return 'slug'
  if (/FOREIGN KEY constraint failed/i.test(m)) return 'image'
  return null
}

// ค่าที่จะลงฐานข้อมูลจากผลตรวจ (v = values, html = ผลตัวแปลง)
function columnsFrom(v, html, now) {
  return {
    title: v.title, slug: v.slug, summary: v.summary, body_markdown: v.body_markdown, body_html: html, render_version: RENDER_VERSION,
    category: v.category, cover_image_id: v.cover_image_id || null, og_image_id: v.og_image_id || null,
    author_name: v.author_name || SAMPLE_AUTHOR, author_role: v.author_role || DEFAULT_AUTHOR_ROLE,
    reviewer_name: LOCKED_REVIEWER.name, reviewer_role: LOCKED_REVIEWER.role,
    seo_title: v.seo_title, seo_description: v.seo_description, updated_at: now,
  }
}

/** สร้างบทความ (เงื่อนไขเพดานจำนวนอยู่ในคำสั่งเดียว — อะตอมิก) คืน { id } | { full: true } | { slugTaken: true } | { badImage: true } */
export async function insertArticle(db, v, html, { status, publishedAt, limit, now = new Date().toISOString() }) {
  const c = columnsFrom(v, html, now)
  try {
    const res = await db.prepare(
      `INSERT INTO articles (lang, slug, title, summary, body_markdown, body_html, render_version, category, cover_image_id, og_image_id,
                             author_name, author_role, reviewer_name, reviewer_role, seo_title, seo_description, status, published_at, updated_at)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19
        WHERE (SELECT COUNT(*) FROM articles WHERE lang = ?1) < ?20`,
    ).bind(DEFAULT_LANG, c.slug, c.title, c.summary, c.body_markdown, c.body_html, c.render_version, c.category, c.cover_image_id, c.og_image_id,
      c.author_name, c.author_role, c.reviewer_name, c.reviewer_role, c.seo_title, c.seo_description, status, publishedAt, c.updated_at, limit).run()
    if ((res.meta?.changes ?? 0) === 0) return { full: true }
    const row = await db.prepare('SELECT id FROM articles WHERE lang = ? AND slug = ?').bind(DEFAULT_LANG, c.slug).first()
    // ไม่ลบ redirect ที่ใช้ slug นี้: หน้าสาธารณะหาบทความจริงที่เผยแพร่ก่อนเสมอ (บทความจริงชนะ) ส่วนร่าง/ยังไม่ถึงวัน = redirect เดิมยังใช้งานได้ ไม่ถูกร่างของคนอื่นทำลาย
    return { id: row.id }
  } catch (err) {
    const kind = classifyDbError(err)
    if (kind === 'slug') return { slugTaken: true }
    if (kind === 'image') return { badImage: true }
    throw err
  }
}

export const MAX_REDIRECTS_PER_ARTICLE = 10

/**
 * แก้บทความ คืน { ok: true } | { missing: true } | { slugTaken: true } — ไม่แตะ faq_json/references_json/translation_group
 * previous = แถวเดิมก่อนแก้ ({ slug, status }): ถ้าบทความ "เผยแพร่อยู่" แล้วเปลี่ยน slug จะเก็บ slug เก่าไว้ใน article_redirects (หน้าสาธารณะ 301 ไป slug ใหม่)
 * ทุกอย่างอยู่ใน db.batch เดียว (ธุรกรรม): UPDATE ล้ม (เช่น slug ซ้ำ) = ไม่มี redirect ค้าง
 */
export async function updateArticle(db, id, v, html, { status, publishedAt, now = new Date().toISOString(), previous = null }) {
  const c = columnsFrom(v, html, now)
  const stmts = [db.prepare(
    `UPDATE articles SET slug = ?, title = ?, summary = ?, body_markdown = ?, body_html = ?, render_version = ?, category = ?, cover_image_id = ?, og_image_id = ?,
            author_name = ?, author_role = ?, reviewer_name = ?, reviewer_role = ?, seo_title = ?, seo_description = ?, status = ?, published_at = ?, updated_at = ?
      WHERE lang = ? AND id = ?`,
  ).bind(c.slug, c.title, c.summary, c.body_markdown, c.body_html, c.render_version, c.category, c.cover_image_id, c.og_image_id,
    c.author_name, c.author_role, c.reviewer_name, c.reviewer_role, c.seo_title, c.seo_description, status, publishedAt, c.updated_at, DEFAULT_LANG, id)]
  const renamed = previous?.status === 'published' && typeof previous.slug === 'string' && previous.slug !== c.slug
  if (renamed) {
    stmts.push(
      db.prepare(
        `INSERT OR REPLACE INTO article_redirects (lang, old_slug, article_id, created_at)
         SELECT ?1, ?2, ?3, ?4 WHERE EXISTS (SELECT 1 FROM articles WHERE lang = ?1 AND id = ?3 AND slug = ?5)`,
      ).bind(DEFAULT_LANG, previous.slug, id, now, c.slug),
      db.prepare(
        `DELETE FROM article_redirects WHERE article_id = ?1 AND old_slug NOT IN (
           SELECT old_slug FROM article_redirects WHERE article_id = ?1 ORDER BY created_at DESC, old_slug LIMIT ?2)`,
      ).bind(id, MAX_REDIRECTS_PER_ARTICLE),
    )
  }
  try {
    const [res] = await db.batch(stmts)
    return (res.meta?.changes ?? 0) > 0 ? { ok: true } : { missing: true }
  } catch (err) {
    const kind = classifyDbError(err)
    if (kind === 'slug') return { slugTaken: true }
    if (kind === 'image') return { badImage: true }
    throw err
  }
}

export async function deleteArticle(db, id) {
  if (!Number.isInteger(id) || id < 1) return 0
  const res = await db.prepare('DELETE FROM articles WHERE lang = ? AND id = ?').bind(DEFAULT_LANG, id).run()
  return res.meta?.changes ?? 0
}

// published_at ที่จะเก็บ: ร่าง = คงค่าเดิม (ไม่ล้าง) · เผยแพร่ = วันที่ที่แอดมินใส่ > ค่าเดิม > ตอนนี้
export function resolvePublishedAt({ status, date, existing, now = new Date().toISOString() }) {
  if (date) return `${date}T00:00:00Z`
  if (status === 'published') return existing ?? now
  return existing ?? null
}
