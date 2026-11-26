// รูปภาพ (ขั้น 7): ตรวจ WebP ฝั่งเซิร์ฟเวอร์ + ชั้นเข้าถึง D1 ของตาราง images
//
// ===== ข้อสรุปจากการวัดจริง (wrangler dev --local, 23–24 พ.ย. 2026) =====
//  - D1 คืนคอลัมน์ BLOB เป็น "อาร์เรย์ตัวเลขธรรมดา" (Array ของ number) ทั้ง first()/all()/raw() — ไม่ใช่ ArrayBuffer/Uint8Array
//  - ภาพ 400 KB = อาร์เรย์ 409,600 ตัว (JSON ~1.46 MB): แปลง JSON ~9 ms + new Uint8Array() ~2 ms บน V8 เครื่องเดสก์ท็อป ≈ 11 ms
//    ซึ่งเกินเพดาน CPU 10 ms/คำขอของแพ็กเกจฟรี => เพดานรูปของแอปจึงตั้งที่ 150 KB (≈ 4 ms) ส่วน CHECK ในฐานข้อมูล (400 KB) เป็นด่านสุดท้ายเท่านั้น
//  - ผูก Uint8Array/ArrayBuffer เป็นพารามิเตอร์ INSERT ได้ปกติ (เก็บเป็น BLOB จริง ผ่าน CHECK typeof(data) = 'blob')
//  - ทางเลือกถ้าต้องการรูปใหญ่กว่านี้: เก็บเป็น base64 TEXT (D1 คืนสตริง แปลงเร็วกว่ามาก ~3 ms ที่ 400 KB) แต่ต้องแก้สคีมา/ข้อตกลง "BLOB" — ยังไม่ทำ
//  - เสิร์ฟ /img/<id> ด้วย Cache-Control: immutable ลดจำนวนครั้งที่อ่านจาก D1 (ข้อจำกัด: แคชของเบราว์เซอร์ ไม่ใช่แคชของ Cloudflare edge)
import { DEFAULT_LANG } from './seed.mjs'
import { CONTROL_MESSAGE, CONTROL_SINGLE } from './textrules.mjs'

export const MAX_IMAGE_BYTES = 150 * 1024
// 2000 px/ด้าน และ 4 ล้านพิกเซล: เพียงพอกับรูปปกบทความ (เบราว์เซอร์ย่อเหลือ ≤ 1600 px ก่อนส่ง) และลดต้นทุนถอดรหัสของ decoder ฝั่งผู้ชม
export const MAX_IMAGE_DIMENSION = 2000
export const MAX_IMAGE_PIXELS = 4 * 1000 * 1000
export const MAX_ALT_LENGTH = 200
export const IMAGE_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

// เพดานจำนวน/ขนาดรวม: DEMO_MODE เข้มกว่า (ใครก็ตามที่เข้าเดโมได้ ถ้ารหัสรั่ว/ลืมปิด ก็ใช้ฐานข้อมูลได้ไม่เกินนี้)
export const imageLimits = (env) => (env?.DEMO_MODE === '1'
  ? { count: 10, totalBytes: 2 * 1024 * 1024 }
  : { count: 100, totalBytes: 20 * 1024 * 1024 })

const ascii = (b, from, to) => String.fromCharCode(...b.subarray(from, to)) // ใช้กับ 4 ไบต์เท่านั้น
const u16 = (b, o) => b[o] | (b[o + 1] << 8)
const u24 = (b, o) => b[o] | (b[o + 1] << 8) | (b[o + 2] << 16)
const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0

const MAX_ICC_BYTES = 8 * 1024
const FOURCC_RIFF = [0x52, 0x49, 0x46, 0x46]
const FOURCC_WEBP = [0x57, 0x45, 0x42, 0x50]

/**
 * ตรวจ + "ล้าง" WebP จากไบต์จริง (ไม่เชื่อ Content-Type/ชื่อไฟล์): RIFF + 'WEBP', ขนาดใน header ตรงความยาวจริง, ไล่ chunk ทุกอันให้อยู่ในขอบเขต
 * chunk ที่อนุญาต: VP8X (ต้องเป็นอันแรก) / ICCP (ต่อจาก VP8X เท่านั้น, ≤ 8 KB, ต้องตรงกับแฟล็ก) / ALPH / VP8 / VP8L
 * ที่ต้องรับ ICCP เพราะ Chrome ใส่โปรไฟล์ sRGB 456 ไบต์ในทุกไฟล์ WebP ที่ canvas.toBlob() ส่งออก (พบตอนทดสอบกับ Chrome จริง) — "ไม่เก็บ" มัน:
 * ผลลัพธ์ bytes ถูกสร้างใหม่จากชิ้นภาพ (VP8/VP8L + ALPH) เท่านั้น ไม่มี ICCP/VP8X ที่ไม่จำเป็น (sRGB คือค่าเริ่มต้นของ WebP อยู่แล้ว)
 * EXIF, XMP, ANIM/ANMF (ภาพเคลื่อนไหว) และ chunk แปลกปลอมถูกปฏิเสธ; กว้าง/สูงอ่านจาก bitstream จริง ≤ 4096 (และ ≤ 16 ล้านพิกเซล)
 * คืน { width, height, bytes } (bytes = ไฟล์ที่ล้างแล้ว ใช้เก็บ) หรือ { error: 'ข้อความไทย' } (ข้อความไม่ใส่ข้อมูลจากไฟล์)
 */
export function parseWebp(bytes) {
  const bad = (error) => ({ error })
  if (!(bytes instanceof Uint8Array)) return bad('ไฟล์รูปไม่ถูกต้อง')
  if (bytes.length === 0) return bad('ไฟล์ว่างเปล่า')
  if (bytes.length > MAX_IMAGE_BYTES) return bad(`ไฟล์ใหญ่เกินกำหนด (สูงสุด ${Math.floor(MAX_IMAGE_BYTES / 1024)} KB)`)
  if (bytes.length < 20 || ascii(bytes, 0, 4) !== 'RIFF' || ascii(bytes, 8, 12) !== 'WEBP') return bad('ไฟล์ไม่ใช่รูป WebP')
  if (u32(bytes, 4) !== bytes.length - 8) return bad('ไฟล์รูปไม่สมบูรณ์')

  let pos = 12
  let canvas = null
  let hasIccFlag = false
  let sawIccp = false
  let alph = null
  let image = null // { id, start, end, width, height }
  let index = 0
  while (pos < bytes.length) {
    if (pos + 8 > bytes.length) return bad('ไฟล์รูปไม่สมบูรณ์')
    const id = ascii(bytes, pos, pos + 4)
    const size = u32(bytes, pos + 4)
    const start = pos + 8
    const end = start + size
    const next = end + (size & 1) // chunk ความยาวคี่มีไบต์เติม 1 ไบต์
    if (end > bytes.length || next > bytes.length) return bad('ไฟล์รูปไม่สมบูรณ์')

    if (id === 'VP8X') {
      if (index !== 0 || size !== 10) return bad('ไฟล์รูปไม่รองรับ')
      const flags = bytes[start]
      if (flags & 0xC1) return bad('ไฟล์รูปไม่รองรับ')
      if (flags & 0x02) return bad('ไม่รองรับรูปเคลื่อนไหว')
      if (flags & 0x0C) return bad('ไม่รองรับรูปที่แนบข้อมูลเมทาดาตา (EXIF/XMP) — ส่งออกใหม่โดยไม่แนบข้อมูลเหล่านั้น')
      hasIccFlag = (flags & 0x20) !== 0
      canvas = { width: u24(bytes, start + 4) + 1, height: u24(bytes, start + 7) + 1 }
    } else if (id === 'ICCP') {
      if (index !== 1 || !canvas || !hasIccFlag || sawIccp || size > MAX_ICC_BYTES) return bad('ไฟล์รูปไม่รองรับ')
      sawIccp = true // ไม่เก็บ ไม่แปล — ข้ามทั้งก้อน
    } else if (id === 'VP8 ') {
      if (image || size < 10 || bytes[start + 3] !== 0x9d || bytes[start + 4] !== 0x01 || bytes[start + 5] !== 0x2a || (bytes[start] & 1) !== 0) return bad('ไฟล์รูปไม่รองรับ')
      image = { id, start, end, width: u16(bytes, start + 6) & 0x3fff, height: u16(bytes, start + 8) & 0x3fff }
    } else if (id === 'VP8L') {
      if (image || size < 5 || bytes[start] !== 0x2f) return bad('ไฟล์รูปไม่รองรับ')
      const bits = u32(bytes, start + 1)
      if (bits >>> 29 !== 0) return bad('ไฟล์รูปไม่รองรับ') // บิต version ของ VP8L ต้องเป็น 0 (ตามสเปก)
      image = { id, start, end, width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 }
    } else if (id === 'ALPH') {
      if (!canvas || image || alph) return bad('ไฟล์รูปไม่รองรับ')
      alph = { start, end }
    } else {
      return bad('ไฟล์รูปมีข้อมูลที่ไม่รองรับ') // EXIF, XMP , ANIM, ANMF และอื่น ๆ
    }
    pos = next
    index++
  }
  if (hasIccFlag !== sawIccp) return bad('ไฟล์รูปไม่สมบูรณ์')
  if (!image) return bad('ไฟล์รูปไม่สมบูรณ์')
  if (alph && image.id !== 'VP8 ') return bad('ไฟล์รูปไม่รองรับ')
  if (canvas && (canvas.width !== image.width || canvas.height !== image.height)) return bad('ไฟล์รูปไม่สมบูรณ์')
  const { width, height } = image
  if (width < 1 || height < 1) return bad('ไฟล์รูปไม่สมบูรณ์')
  if (width > MAX_IMAGE_DIMENSION || height > MAX_IMAGE_DIMENSION || width * height > MAX_IMAGE_PIXELS) return bad(`ขนาดภาพใหญ่เกินกำหนด (สูงสุด ${MAX_IMAGE_DIMENSION} พิกเซลต่อด้าน)`)

  // สร้างไฟล์ใหม่จากชิ้นภาพเท่านั้น (ไม่คัดลอก chunk อื่น ๆ จากต้นฉบับ) — จองบัฟเฟอร์ครั้งเดียว + set(subarray) + DataView
  // (เวอร์ชันแรกใช้ spread/flat/Uint8Array.from จากอาร์เรย์ตัวเลข: 150 KB ใช้ CPU ~15–30 ms เกินเพดาน 10 ms ของ Workers ฟรี — ดูผลวัดใน README)
  const clean = rebuildWebp(bytes, image, alph, width, height)
  if (clean.length > MAX_IMAGE_BYTES) return bad(`ไฟล์ใหญ่เกินกำหนด (สูงสุด ${Math.floor(MAX_IMAGE_BYTES / 1024)} KB)`)
  return { width, height, bytes: clean }
}

const chunkSize = (n) => 8 + n + (n & 1)

function rebuildWebp(src, image, alph, width, height) {
  const imgLen = image.end - image.start
  const alphLen = alph ? alph.end - alph.start : 0
  const total = 12 + (alph ? chunkSize(10) + chunkSize(alphLen) : 0) + chunkSize(imgLen)
  const out = new Uint8Array(total) // เริ่มเป็น 0 ทั้งหมด = ไบต์เติมของ chunk คี่เป็น 0 อยู่แล้ว
  const dv = new DataView(out.buffer)
  out.set(FOURCC_RIFF, 0)
  dv.setUint32(4, total - 8, true)
  out.set(FOURCC_WEBP, 8)
  let o = 12
  const put = (id, data) => {
    for (let i = 0; i < 4; i++) out[o + i] = id.charCodeAt(i)
    dv.setUint32(o + 4, data.length, true)
    out.set(data, o + 8)
    o += chunkSize(data.length)
  }
  if (alph) {
    const vp8x = new Uint8Array(10)
    vp8x[0] = 0x10 // มีอัลฟา (ไม่มี ICC/EXIF/XMP/ภาพเคลื่อนไหว)
    const w = width - 1
    const h = height - 1
    vp8x[4] = w & 255; vp8x[5] = (w >> 8) & 255; vp8x[6] = (w >> 16) & 255
    vp8x[7] = h & 255; vp8x[8] = (h >> 8) & 255; vp8x[9] = (h >> 16) & 255
    put('VP8X', vp8x)
    put('ALPH', src.subarray(alph.start, alph.end))
  }
  put(image.id, src.subarray(image.start, image.end))
  return out
}

// alt ของรูป: บังคับ 1–200 ตัวอักษร ไม่มีตัวควบคุม (ใช้แสดงผ่าน html`` เท่านั้น)
export function validateAlt(value) {
  if (typeof value !== 'string') return { error: 'กรุณาใส่คำอธิบายรูป (alt)' }
  // ตรวจตัวควบคุม/ตัวอักษรมองไม่เห็นจากค่าดิบก่อน (\s ของ JS รวม U+FEFF — ถ้ารวมช่องว่างก่อนจะกลายเป็นช่องว่างเงียบ ๆ แทนที่จะถูกปฏิเสธ); \n \t เป็นช่องว่างปกติได้
  if (CONTROL_SINGLE.test(value.replace(/[\n\r\t]/g, ' '))) return { error: CONTROL_MESSAGE }
  const alt = value.replace(/\s+/g, ' ').trim()
  if (alt === '') return { error: 'กรุณาใส่คำอธิบายรูป (alt) — จำเป็นสำหรับผู้ใช้โปรแกรมอ่านหน้าจอ' }
  if (alt.length > MAX_ALT_LENGTH) return { error: `คำอธิบายรูปยาวเกินกำหนด (สูงสุด ${MAX_ALT_LENGTH} ตัวอักษร)` }
  if (CONTROL_SINGLE.test(alt)) return { error: CONTROL_MESSAGE }
  return { alt }
}

// D1 คืน BLOB เป็น Array ของตัวเลข (ดูหัวไฟล์); ของจำลอง/สภาพแวดล้อมอื่นอาจคืน Uint8Array/ArrayBuffer — รับได้ทั้งหมด
export function toBytes(data) {
  if (data instanceof Uint8Array) return data
  if (data instanceof ArrayBuffer) return new Uint8Array(data)
  // วัดแล้ว Uint8Array.from(อาร์เรย์) เร็วกว่า new Uint8Array(อาร์เรย์) ราว 4 เท่า (150 KB: ~0.15 vs ~0.67 ms) — ส่วนที่แพงจริงคือ JSON ของ D1 ที่แปลงก่อนถึงโค้ดเรา
  if (Array.isArray(data)) return Uint8Array.from(data)
  return null
}

// ---------------------------------------------------------------------------------------------
// D1 (ทุกคิวรีผูกค่าด้วย bind)
// ---------------------------------------------------------------------------------------------
export async function getImage(db, id) {
  if (typeof id !== 'string' || !IMAGE_ID_RE.test(id)) return null
  const row = await db.prepare('SELECT data FROM images WHERE id = ?').bind(id).first()
  return row ? toBytes(row.data) : null
}

// ตรวจว่ามีรูปจริง (ไม่อ่านไบต์) — ใช้ก่อนตอบ 304
export async function hasImage(db, id) {
  return typeof id === 'string' && IMAGE_ID_RE.test(id) && (await db.prepare('SELECT 1 AS ok FROM images WHERE id = ?').bind(id).first()) !== null
}

export async function getImageInfo(db, id) {
  if (typeof id !== 'string' || !IMAGE_ID_RE.test(id)) return null
  return db.prepare('SELECT id, width, height, alt, created_at, length(data) AS size FROM images WHERE id = ?').bind(id).first()
}

// รายการรูป (ไม่ดึงไบต์ — length(data) คำนวณใน SQLite) พร้อมจำนวนบทความที่ใช้เป็นรูปปก/รูปแชร์
export async function listImages(db, limit = 200) {
  const { results } = await db.prepare(
    `SELECT i.id, i.width, i.height, i.alt, i.created_at, length(i.data) AS size,
            (SELECT COUNT(*) FROM articles a WHERE a.cover_image_id = i.id OR a.og_image_id = i.id) AS used
       FROM images i ORDER BY i.created_at DESC, i.id LIMIT ?`,
  ).bind(limit).all()
  return results
}

export async function imageStats(db) {
  const row = await db.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(length(data)), 0) AS bytes FROM images').first()
  return { count: row?.n ?? 0, bytes: row?.bytes ?? 0 }
}

/**
 * บันทึกรูป — คำสั่งเดียวแบบมีเงื่อนไข (อะตอมิก): เขียนเมื่อจำนวนรูปและขนาดรวมหลังเพิ่มยังไม่เกินเพดานเท่านั้น
 * คืน { id } หรือ { full: true } เมื่อชนเพดาน
 */
export async function insertImage(db, { bytes, width, height, alt, limits, now = new Date().toISOString() }) {
  const id = crypto.randomUUID()
  const res = await db.prepare(
    `INSERT INTO images (id, mime, data, width, height, alt, created_at)
     SELECT ?1, 'image/webp', ?2, ?3, ?4, ?5, ?6
      WHERE (SELECT COUNT(*) FROM images) < ?7
        AND (SELECT COALESCE(SUM(length(data)), 0) FROM images) + ?8 <= ?9`,
  ).bind(id, bytes, width, height, alt, now, limits.count, bytes.length, limits.totalBytes).run()
  return (res.meta?.changes ?? 0) > 0 ? { id } : { full: true }
}

// ลบรูป: บทความที่อ้างถึงถูกตั้ง cover_image_id/og_image_id เป็น NULL โดย FK (ON DELETE SET NULL) — คืนจำนวนแถวที่ลบ
export async function deleteImage(db, id) {
  if (typeof id !== 'string' || !IMAGE_ID_RE.test(id)) return 0
  const res = await db.prepare('DELETE FROM images WHERE id = ?').bind(id).run()
  return res.meta?.changes ?? 0
}

export const IMAGE_LANG = DEFAULT_LANG
