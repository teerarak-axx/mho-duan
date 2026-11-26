import { DEFAULT_LANG, DEFAULT_SETTINGS, DemoResetRefused, DemoResetTooSoon, EDITABLE_SETTING_KEYS, isEditableSettingKey, resetDemo, seedIfEmpty } from './seed.mjs'

// ชั้นเข้าถึง D1 (async) — ทุกคิวรีใช้ prepare().bind() เท่านั้น ห้ามต่อสตริง SQL ด้วยค่าจากผู้ใช้
// ฟังก์ชันรับ db (D1Database) เป็นพารามิเตอร์แรก เพื่อเทสต์ด้วยของจำลองได้

export { resetDemo, DemoResetRefused, DemoResetTooSoon }

// อ่านข้อความทั้งหมดของภาษานั้น เป็นออบเจ็กต์ { key: value }
// ค่าเริ่มต้นในโค้ดถูกผสมใต้ค่าในฐานข้อมูล => ฐานข้อมูลว่างเว็บก็ยังขึ้น (ข้อ 4 ของแผน)
// ทิ้งแถวที่คีย์ไม่อยู่ใน whitelist (EDITABLE_SETTING_KEYS) — คีย์แปลกปลอมที่ใครเขียนลง settings ไม่มีผลต่อหน้าเว็บ
export async function getSettings(db, lang = DEFAULT_LANG) {
  const { results } = await db.prepare('SELECT key, value FROM settings WHERE lang = ?').bind(lang).all()
  const fromDb = Object.fromEntries(results.filter((r) => EDITABLE_SETTING_KEYS.has(r.key)).map((r) => [r.key, r.value]))
  return lang === DEFAULT_LANG ? { ...DEFAULT_SETTINGS, ...fromDb } : fromDb
}

// เขียน settings (หลังบ้าน): upserts = [[key, value]], deletes = [key] (ลบ = กลับไปใช้ค่าเริ่มต้นในโค้ด) — ธุรกรรมเดียว (db.batch)
// ด่านที่สองของ whitelist: คีย์นอก EDITABLE_SETTING_KEYS ถูกปฏิเสธที่นี่แม้โค้ดข้างบนพลาด; ค่าทุกตัวผูกด้วย bind; 25 แถว x 3 = 75 พารามิเตอร์ต่อคำสั่ง (เพดาน 100)
export async function writeSettings(db, lang, upserts, deletes) {
  for (const key of [...upserts.map(([k]) => k), ...deletes]) if (!isEditableSettingKey(key)) throw new Error('writeSettings: คีย์นอก whitelist')
  const stmts = []
  for (let i = 0; i < upserts.length; i += 25) {
    const chunk = upserts.slice(i, i + 25)
    stmts.push(db.prepare(
      `INSERT INTO settings (lang, key, value) VALUES ${chunk.map(() => '(?, ?, ?)').join(', ')}
       ON CONFLICT (lang, key) DO UPDATE SET value = excluded.value`,
    ).bind(...chunk.flatMap(([k, v]) => [lang, k, v])))
  }
  for (let i = 0; i < deletes.length; i += 50) {
    const chunk = deletes.slice(i, i + 50)
    stmts.push(db.prepare(`DELETE FROM settings WHERE lang = ? AND key IN (${chunk.map(() => '?').join(', ')})`).bind(lang, ...chunk))
  }
  if (stmts.length) await db.batch(stmts)
}

export const clampInt = (n, min, max, fallback) => (Number.isInteger(n) ? Math.min(max, Math.max(min, n)) : fallback)

// ===== อ่านบทความสำหรับหน้าสาธารณะ/SEO (ขั้น 8) =====
// กฎ: หน้าสาธารณะ "ต้องใช้เฉพาะฟังก์ชันกลุ่มนี้" (listPublishedArticles, countPublishedArticles, getPublishedArticle, listRelatedArticles,
// listSitemapArticles, findRedirectSlug) — ทุกตัวกรอง status = 'published' และ published_at ไม่เกิน "ตอนนี้" (วันที่ในอนาคตยังไม่แสดง)
// ห้ามนำ getArticle / listAdminArticles (หลังบ้าน: เห็นฉบับร่างด้วย) ไปใช้ในไฟล์สาธารณะ — มีเทสต์สแกนไฟล์
// now: ตอนนี้แบบ ISO วินาที ('2026-11-24T05:37:26Z') ให้เทียบเป็นสตริงกับ published_at ได้ (ทุกค่าเป็น ISO UTC); เทสต์ส่ง now เองได้
export const isoSeconds = (now = new Date()) => `${new Date(now).toISOString().slice(0, 19)}Z`

// คอลัมน์รูปปกจาก JOIN (ไม่ดึง data ของรูป) — ใช้ทั้งการ์ดและหน้าบทความ
const COVER_COLUMNS = 'c.width AS cover_width, c.height AS cover_height, c.alt AS cover_alt'
const COVER_JOIN = 'LEFT JOIN images c ON c.id = a.cover_image_id'
// ?1 = lang, ?2 = ตอนนี้ (isoSeconds) — ตัวแปรอื่นของแต่ละคิวรีเริ่มที่ ?3
const LIVE = `a.lang = ?1 AND a.status = 'published' AND a.published_at IS NOT NULL AND a.published_at <= ?2`

// บทความที่เผยแพร่แล้ว เรียงใหม่สุดก่อน (ไม่ดึง body เพื่อให้เบา) — category เป็น null = ทุกหมวด
export async function listPublishedArticles(db, { lang = DEFAULT_LANG, category = null, limit = 9, offset = 0, now = new Date() } = {}) {
  const { results } = await db.prepare(
    `SELECT a.id, a.lang, a.slug, a.title, a.summary, a.category, a.cover_image_id, a.author_name, a.published_at, a.updated_at, ${COVER_COLUMNS}
       FROM articles a ${COVER_JOIN}
      WHERE ${LIVE} AND (?3 IS NULL OR a.category = ?3)
      ORDER BY a.published_at DESC, a.id DESC
      LIMIT ?4 OFFSET ?5`,
  ).bind(lang, isoSeconds(now), category, clampInt(limit, 1, 100, 9), clampInt(offset, 0, 100000, 0)).all()
  return results
}

export async function countPublishedArticles(db, { lang = DEFAULT_LANG, category = null, now = new Date() } = {}) {
  const row = await db.prepare(
    `SELECT COUNT(*) AS n FROM articles a WHERE ${LIVE} AND (?3 IS NULL OR a.category = ?3)`,
  ).bind(lang, isoSeconds(now), category).first()
  return row?.n ?? 0
}

// บทความเดียวตาม slug (เฉพาะที่เผยแพร่แล้ว และถึงวันเผยแพร่แล้ว) — ไม่พบ/ฉบับร่าง/ยังไม่ถึงวัน = null
// แนบข้อมูลรูปปก + รูปแชร์ (og) จากตาราง images เฉพาะ id/ขนาด/alt (ไม่มีไบต์) — null = ไม่มีรูปนั้นจริงในฐานข้อมูล (รูปถูกลบ)
export async function getPublishedArticle(db, slug, lang = DEFAULT_LANG, { now = new Date() } = {}) {
  return db.prepare(
    `SELECT a.*, ${COVER_COLUMNS}, o.id AS og_ok_id, o.width AS og_width, o.height AS og_height, o.alt AS og_alt
       FROM articles a ${COVER_JOIN} LEFT JOIN images o ON o.id = a.og_image_id
      WHERE ${LIVE} AND a.slug = ?3`,
  ).bind(lang, isoSeconds(now), slug).first()
}

// บทความที่เกี่ยวข้อง: หมวดเดียวกัน ไม่รวมตัวเอง ใหม่สุดก่อน
export async function listRelatedArticles(db, { lang = DEFAULT_LANG, category, excludeId, limit = 3, now = new Date() }) {
  const { results } = await db.prepare(
    `SELECT a.id, a.lang, a.slug, a.title, a.summary, a.category, a.cover_image_id, a.author_name, a.published_at, a.updated_at, ${COVER_COLUMNS}
       FROM articles a ${COVER_JOIN}
      WHERE ${LIVE} AND a.category = ?3 AND a.id <> ?4
      ORDER BY a.published_at DESC, a.id DESC
      LIMIT ?5`,
  ).bind(lang, isoSeconds(now), category, Number.isInteger(excludeId) ? excludeId : 0, clampInt(limit, 1, 12, 3)).all()
  return results
}

// สำหรับ sitemap.xml / llms.txt: เฉพาะที่เผยแพร่แล้ว (ไม่ดึง body) เพดาน 5,000 แถว (sitemap หนึ่งไฟล์รับได้ 50,000 URL)
export async function listSitemapArticles(db, { lang = DEFAULT_LANG, now = new Date() } = {}) {
  const { results } = await db.prepare(
    `SELECT a.slug, a.title, a.summary, a.published_at, a.updated_at
       FROM articles a
      WHERE ${LIVE}
      ORDER BY a.published_at DESC, a.id DESC
      LIMIT 5000`,
  ).bind(lang, isoSeconds(now)).all()
  return results
}

// slug เก่า -> slug ปัจจุบันของบทความเดียวกัน (เฉพาะเมื่อบทความปลายทางเผยแพร่อยู่แล้วเท่านั้น); ไม่พบ = null
export async function findRedirectSlug(db, oldSlug, lang = DEFAULT_LANG, { now = new Date() } = {}) {
  const row = await db.prepare(
    `SELECT a.slug AS slug FROM article_redirects r JOIN articles a ON a.id = r.article_id
      WHERE r.lang = ?1 AND r.old_slug = ?3 AND ${LIVE}`,
  ).bind(lang, isoSeconds(now), oldSlug).first()
  return row?.slug ?? null
}

// ใส่ข้อมูลเดโมอัตโนมัติเมื่อฐานข้อมูลว่าง — ตรวจเบา ๆ ครั้งเดียวต่อ isolate (ตัวแปรโมดูล) แล้วให้ seedIfEmpty ตัดสินแบบอะตอมิก
// ทำเฉพาะ DEMO_MODE=1: โหมดจริงฐานข้อมูลเริ่มว่างและใช้ค่าเริ่มต้นในโค้ดแทน ไม่เอาบทความตัวอย่างไปปนกับของลูกค้า
// (DEMO_MODE ไม่เกี่ยวกับการแสดงรหัสแอดมิน — เดโมออนไลน์ไม่แสดงรหัสเสมอ)
let seedCheck = null

export function ensureSeeded(db, env) {
  if (env?.DEMO_MODE !== '1') return Promise.resolve(false)
  seedCheck ??= (async () => {
    const row = await db.prepare(
      'SELECT (SELECT COUNT(*) FROM settings) AS s, (SELECT COUNT(*) FROM articles) AS a, (SELECT COUNT(*) FROM images) AS i',
    ).first()
    if (row.s === 0 && row.a === 0 && row.i === 0) return seedIfEmpty(db, env) // ตัวตัดสินจริงคือ SQL ใน seedIfEmpty
    return false
  })().catch((err) => {
    seedCheck = null // ล้มเหลว (เช่น ยังไม่ได้ migrate) ให้ลองใหม่ในคำขอถัดไป
    throw err
  })
  return seedCheck
}

// สำหรับเทสต์เท่านั้น: ล้างสถานะ "ตรวจแล้ว"
export function _resetSeedCheckForTests() {
  seedCheck = null
}
