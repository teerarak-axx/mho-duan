import { isIndexable } from './seo.mjs'

// Header ความปลอดภัยและนโยบายแคชของคำตอบที่ Worker สร้างเอง (หน้า HTML, แอดมิน, /img/*, robots, sitemap ฯลฯ)
// ไฟล์สถิตย์ใน public/ ไม่ผ่านไฟล์นี้ — ใช้ public/_headers ซึ่งต้องมี CSP เดียวกัน (เทสต์เทียบให้ ดู test/headers.test.mjs)

// ===== CSP: "ห้ามผ่อน" 'unsafe-inline' (M3) =====
// style-src 'self' และ script-src 'self' = ไม่มี inline script/style ทุกชนิด ตัวนี้คือชั้นกัน XSS ชั้นสุดท้าย
// ผลต่อโค้ดหน้าเว็บ (กฎบังคับ — มีเทสต์สแกนทุกหน้าที่ Worker เรนเดอร์):
//   - ห้ามใส่ style="..." และห้ามมี <style> ในหน้าที่เรนเดอร์ (รวมถึง style="--d:..." สำหรับหน่วงแอนิเมชัน)
//   - ใช้คลาส CSS (เช่น .d1 ... .d8) หรือ CSSOM ใน JS ไฟล์ภายนอก: el.style.setProperty('--d', '120ms')
//     (CSSOM ไม่ถูก style-src บล็อก ต่างจากแอตทริบิวต์ style=)
//   - ห้ามใส่ onclick= ฯลฯ และ <script> ที่มีโค้ดในหน้า (มีเฉพาะ <script type="application/ld+json"> ซึ่งไม่ใช่สคริปต์ที่รัน)
//   - ฟอนต์ใช้โฮสต์เองเท่านั้น (font-src 'self') — Google Fonts ถูก CSP บล็อก
// ถ้ารู้สึกว่าต้องผ่อน CSP เพื่อให้ฟีเจอร์ทำงาน ให้เปลี่ยนฟีเจอร์ ไม่ใช่เปลี่ยน CSP
export const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ')

// กล้อง/ไมค์/ตำแหน่ง/จ่ายเงิน/อุปกรณ์ต่อพ่วง/เซนเซอร์ — เว็บนี้ไม่ใช้อะไรเลย ปิดทั้งหมด
// ใส่เฉพาะฟีเจอร์ที่ Chrome รู้จัก: ลอง Chrome จริงแล้ว 'bluetooth' ขึ้น warning "Unrecognized feature" ทุกหน้า จึงตัดออก (23 พ.ย. 2026)
export const PERMISSIONS_POLICY = [
  'camera=()', 'microphone=()', 'geolocation=()', 'payment=()', 'usb=()', 'serial=()',
  'accelerometer=()', 'gyroscope=()', 'magnetometer=()',
].join(', ')

// HSTS: 1 ปี ไม่ใส่ includeSubDomains/preload (โดเมนลูกค้าอาจมีซับโดเมนอื่นที่ยังไม่รองรับ HTTPS)
// เบราว์เซอร์ถือตามเฉพาะที่มาทาง HTTPS (บน localhost/http ถูกเมินเอง)
export const HSTS = 'max-age=31536000'

// header ที่ใช้ร่วมกับ public/_headers (ห้ามมี X-Robots-Tag ในนี้ — ขึ้นกับ SITE_INDEXABLE ต่อคำขอ)
// COOP/CORP same-origin: กันหน้าอื่นเปิด/ดึงทรัพยากรของเว็บนี้แบบข้ามต้นทาง (Spectre-style, cross-site leak) — ไม่ใส่ COEP (เสี่ยงทำของพัง ไม่จำเป็นกับเว็บนี้)
// X-Permitted-Cross-Domain-Policies none: ปิดไฟล์นโยบายข้ามโดเมนของ Flash/PDF (ข้อ 6 ใน security-reports)
export const SHARED_SECURITY_HEADERS = {
  'Content-Security-Policy': CSP,
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Strict-Transport-Security': HSTS,
  'Permissions-Policy': PERMISSIONS_POLICY,
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'X-Permitted-Cross-Domain-Policies': 'none',
}

// CSP ของ /img/<id> (ไบต์รูปจากฐานข้อมูล): ไม่โหลด/รันอะไรเลย + sandbox — ต่อให้มีไบต์แปลกปลอมหลุดมาก็เปิดเป็นเอกสารรันสคริปต์ไม่ได้
export const IMAGE_CSP = "default-src 'none'; sandbox"
export const CACHE_NONE = 'no-store'
export const CACHE_IMMUTABLE = 'public, max-age=31536000, immutable'

// เส้นทางที่ "ห้ามแคช" เสมอ ไม่ว่าโค้ดเรียกขออะไร (หลังบ้าน, ทุกคำตอบที่ตั้ง cookie)
// pathname ที่ส่งเข้ามาต้องเป็น path "หลังตัดคำนำหน้าภาษา" แล้ว (เช่น /en/admin -> /admin) — ดู src/lang.mjs
// ===== ที่อยู่ของหลังบ้าน: normalize ที่เดียว (ขั้น 6) =====
// normalizeAdminPath ใช้ทั้งตัดสินว่า "เป็นหลังบ้านไหม" (isAdminPath) และ "ตรงเส้นทางไหน" (ROUTES ใน src/admin.mjs) — ใช้ค่าเดียวกัน ไม่มีสองมาตรฐาน
//  - ถอดรหัส %xx เป็นกลุ่ม ๆ; กลุ่มที่ถอดไม่ได้ (UTF-8 เสีย เช่น %E0%A4) ถอดทีละไบต์ASCII แทน — ไม่โยนทั้งก้อน ('/%61dmin%' ยังเป็น /admin%)
//  - ถอดซ้ำสูงสุด 3 รอบ (กัน %2561 = %61 = a), ตัวพิมพ์เล็ก, ยุบ / และ \ ซ้ำเป็น / ตัวเดียว, ตัด / ท้าย
export function normalizeAdminPath(pathname) {
  let p = String(pathname)
  for (let i = 0; i < 3; i++) {
    const next = p.replace(/(?:%[0-9a-fA-F]{2})+/g, (run) => {
      try { return decodeURIComponent(run) } catch {
        return run.replace(/%([0-9a-fA-F]{2})/g, (m, h) => (parseInt(h, 16) < 0x80 ? String.fromCharCode(parseInt(h, 16)) : m))
      }
    })
    if (next === p) break
    p = next
  }
  p = p.toLowerCase().replace(/[\\/]+/g, '/')
  return p.length > 1 ? p.replace(/\/+$/, '') : p
}
// "เป็นของหลังบ้านไหม" — ใช้จุดเดียวทั้งเรื่องสิทธิ์ (src/admin.mjs), แคช และ noindex: ขึ้นต้นด้วย /admin, /api/admin หรือ /_admin (หลัง normalize)
// เทียบแบบกว้างโดยตั้งใจ (default-deny): /%61dmin, //admin, /ADMIN/x, /administrator ก็นับเป็นหลังบ้าน
export function isAdminPath(pathname) {
  const p = normalizeAdminPath(pathname)
  return p.startsWith('/admin') || p.startsWith('/api/admin') || p.startsWith('/_admin')
}
const isNeverCached = isAdminPath
// immutable ใช้ได้เฉพาะโฟลเดอร์ที่ชื่อไฟล์/URL เปลี่ยนเมื่อเนื้อหาเปลี่ยน (รูปจากฐานข้อมูล id สุ่ม, ฟอนต์ที่ชื่อมีเวอร์ชัน, css/js ที่ลิงก์ด้วย ?v=)
const IMMUTABLE_PREFIXES = ['/img/', '/fonts/', '/css/', '/js/']

// Response บางชนิด "แก้ header ไม่ได้" (Response.redirect, คำตอบของ fetch/env.ASSETS.fetch) — set() แล้วโยน
// "TypeError: Can't modify immutable headers" (N1) ทางออกเดียว = คัดลอกก่อนแก้ ฟังก์ชันนี้เป็นจุดเดียวที่ทำการคัดลอก
const mutableCopy = (response) => new Response(response.body, response)

/**
 * สร้าง Response พร้อม header ความปลอดภัยชุดเดียวกันทุกคำตอบ
 * cookies: รายการสตริง Set-Cookie (append ทีละค่า)
 * cache: 'none' (ค่าเริ่มต้น = no-store) | 'immutable' (เฉพาะ path ใน IMMUTABLE_PREFIXES — ที่อื่นถูกบังคับกลับเป็น no-store ใน finalize)
 * ห้ามใช้ Response.redirect() — ใช้ redirect() ข้างล่าง
 */
export function respond(env, body, { status = 200, type = 'text/html; charset=utf-8', cache = 'none', headers: extra, cookies = [] } = {}) {
  const headers = new Headers({
    'Content-Type': type,
    ...SHARED_SECURITY_HEADERS,
    'Cache-Control': cache === 'immutable' ? CACHE_IMMUTABLE : CACHE_NONE,
  })
  // SITE_INDEXABLE ไม่ตั้ง = noindex ทั้งเว็บ (ข้อ 8.1)
  if (!isIndexable(env)) headers.set('X-Robots-Tag', 'noindex, nofollow')
  if (extra) for (const [k, v] of Object.entries(extra)) headers.set(k, v)
  // Set-Cookie ต้องใช้ append (หลายค่าได้ — เช่น ตั้งเซสชัน + ล้างคุกกี้ก่อนล็อกอินพร้อมกัน) จึงแยกพารามิเตอร์ cookies
  for (const c of cookies) headers.append('Set-Cookie', c)
  return new Response(body, { status, headers })
}

// Allow ของ 405: เว็บนี้รับเฉพาะ GET/HEAD (ฟอร์มหลังบ้านมีเส้นทางของตัวเองในขั้น 6 — ถ้าจะตอบ 405 ที่นั่นให้ส่ง allow ของเส้นทางนั้น)
export const methodNotAllowed = (env, allow = 'GET, HEAD') =>
  respond(env, 'Method Not Allowed', { status: 405, type: 'text/plain; charset=utf-8', headers: { Allow: allow } })

// เปลี่ยนเส้นทางแบบ same-origin เท่านั้น (กัน open redirect): ต้องขึ้นต้น "/" และไม่ใช่ "//" หรือ "/\\" ที่เบราว์เซอร์ตีความเป็นโฮสต์อื่น
export function redirect(env, location, status = 302, { cookies = [], headers = {} } = {}) {
  if (typeof location !== 'string' || !/^\/(?![/\\])/.test(location) || /[\u0000-\u001f\u007f]/.test(location)) {
    throw new Error('redirect: ต้องเป็นพาธภายในที่ขึ้นต้นด้วย /')
  }
  return respond(env, '', { status, type: 'text/plain; charset=utf-8', headers: { ...headers, Location: location }, cookies })
}

/**
 * ด่านสุดท้ายของ "ทุกคำตอบ" ก่อนส่งออก (ใช้ใน fetch) — คัดลอก Response ก่อน (header ของต้นฉบับอาจแก้ไม่ได้) แล้ว
 *  - ใส่ header ความปลอดภัยชุดมาตรฐานเสมอ (ทับค่าเดิม) + X-Robots-Tag เมื่อไม่ได้เปิด SITE_INDEXABLE
 *  - นโยบายแคช: ไม่มี Cache-Control = no-store; /admin* และคำตอบที่มี Set-Cookie = no-store เสมอ;
 *    ค่า immutable นอก IMMUTABLE_PREFIXES ถูกลดเป็น no-store
 * pathname = path หลังตัดคำนำหน้าภาษา
 */
export function finalize(env, response, pathname) {
  const res = applyCachePolicy(pathname, response)
  for (const [k, v] of Object.entries(SHARED_SECURITY_HEADERS)) {
    if (k === 'Content-Security-Policy' && res.headers.get(k) === IMAGE_CSP) continue // ข้อยกเว้นเดียว: /img/* ที่ตั้ง CSP เข้มกว่า (ค่าตรงตัว)
    res.headers.set(k, v)
  }
  // หลังบ้านและหน้า 404 ต้อง noindex เสมอ แม้เว็บลูกค้าตั้ง SITE_INDEXABLE=1
  if (!isIndexable(env) || isAdminPath(pathname) || res.status === 404) res.headers.set('X-Robots-Tag', 'noindex, nofollow')
  return res
}

// นโยบายแคชอย่างเดียว (คืน Response ใหม่ที่แก้ header ได้เสมอ ไม่แก้ตัวที่ส่งเข้ามา)
export function applyCachePolicy(pathname, response) {
  const res = mutableCopy(response)
  const current = res.headers.get('Cache-Control')
  const mustNotCache = isNeverCached(pathname) || res.headers.has('Set-Cookie')
  const immutableAllowed = IMMUTABLE_PREFIXES.some((p) => pathname.startsWith(p)) && !mustNotCache
  if (!current || mustNotCache || (current === CACHE_IMMUTABLE && !immutableAllowed)) {
    res.headers.set('Cache-Control', CACHE_NONE)
  }
  return res
}
