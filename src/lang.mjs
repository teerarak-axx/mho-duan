// ข้อ 8.2: แยกคำนำหน้าภาษาออกจาก path ตั้งแต่ต้น — ไทยอยู่ที่ราก, /en/* สงวนไว้ (ตอนนี้ตอบ 404)
// path ที่คืนคือ "หลังตัดคำนำหน้า" และเป็นตัวที่ต้องใช้กับการตัดสินใจเรื่องสิทธิ์/แคชทั้งหมด (L-2)
export function splitLang(pathname) {
  if (pathname === '/en' || pathname.startsWith('/en/')) return { lang: 'en', path: pathname.slice(3) || '/' }
  return { lang: 'th', path: pathname }
}

// ภาษาที่ "เปิดใช้จริง" ตอนนี้ (ขั้น 8): มีแค่ไทย — โครง /en เตรียมไว้แต่ยังไม่เปิด (index.mjs ตอบ 404 ให้ /en/*)
// เมื่อเปิดภาษาอังกฤษ: เพิ่ม 'en' ที่นี่ แล้ว seo.mjs จะใส่ <link rel="alternate" hreflang> ของทุกภาษา (+ x-default = ไทย) ให้ทุกหน้าเอง
// (ยังต้องมีเนื้อหา /en จริง + sitemap แบบมี xhtml:link ตอนนั้น — ดู docs/PLAN.md ข้อ 8.2)
export const ENABLED_LANGS = Object.freeze(['th'])
export const DEFAULT_PUBLIC_LANG = 'th'
// คำนำหน้าพาธของภาษา: ไทยอยู่ที่ราก ภาษาอื่นขึ้นต้น /<lang>
export const langPrefix = (lang) => (lang === DEFAULT_PUBLIC_LANG ? '' : `/${lang}`)
// รหัสภาษาสำหรับ og:locale
export const OG_LOCALES = Object.freeze({ th: 'th_TH', en: 'en_US' })
